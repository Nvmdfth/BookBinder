const { spawn } = require('child_process');

/**
 * 256 MB. A personal library dumps to tens of kilobytes; this exists so a
 * pathological archive fails loudly instead of exhausting the container.
 */
const MAX_ARCHIVE_BYTES = 256 * 1024 * 1024;

/**
 * Connection arguments, read from the same env vars db.js uses.
 *
 * Mirrors db.js's exact fallback chain (DB_* first, then the standard PG*
 * vars, then the hardcoded default) so a PG*-configured deployment backs up
 * the same database the app actually serves. These are passed as explicit
 * -h/-p/-U/-d flags, which override any PG* vars the child would otherwise
 * inherit from the environment — so a mismatch here silently archives (or
 * restores into) the wrong database rather than failing loudly.
 *
 * Passed as an array to spawn with no shell, so a database name containing a
 * quote or a semicolon is an argument and never a second command.
 */
function connectionArgs() {
  return [
    '-h', process.env.DB_HOST || process.env.PGHOST || 'localhost',
    '-p', String(process.env.DB_PORT || process.env.PGPORT || 5432),
    '-U', process.env.DB_USER || process.env.PGUSER || 'postgres',
    '-d', process.env.DB_NAME || process.env.PGDATABASE || 'bookbinder',
  ];
}

/** The password never appears in argv, where any process listing would show it. */
function childEnv() {
  return {
    ...process.env,
    PGPASSWORD: process.env.DB_PASSWORD || process.env.PGPASSWORD || 'postgres',
  };
}

function describeSpawnError(binary, error) {
  if (error.code === 'ENOENT') {
    return new Error(
      `${binary} is not available in this container. The image must install the ` +
      'postgresql16-client package.'
    );
  }
  return error;
}

/**
 * Produce a --format=custom archive.
 *
 * Buffers rather than streams to the response on purpose. Streaming commits the
 * HTTP headers on the first chunk, so a dump that dies halfway is delivered as a
 * truncated file carrying a 200 — an unusable backup that every automated check
 * records as a success. Holding the bytes until the exit code is known keeps the
 * process result and the HTTP status on the same side of the decision.
 *
 * `maxBytes` defaults to MAX_ARCHIVE_BYTES; it is overridable only so tests can
 * exercise the cap without allocating a real 256MB buffer.
 */
function dumpDatabase({ maxBytes = MAX_ARCHIVE_BYTES } = {}) {
  return capture('pg_dump', [...connectionArgs(), '--format=custom', '--no-owner'], { maxBytes });
}

/** Run a program, feed it `input`, and resolve everything it printed once it has succeeded. */
function capture(binary, args, { input, maxBytes = MAX_ARCHIVE_BYTES } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args, { env: childEnv() });

    const chunks = [];
    let size = 0;
    let stderr = '';
    let settled = false;
    let closeReceived = false;
    let closeCode = null;
    let stdoutEnded = false;

    const fail = (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    };

    /**
     * The process closing and stdout ending are two separate events, and Node
     * delivers buffered stdout data on a later tick than 'close'. Resolving on
     * 'close' alone risks resolving before the buffered bytes have arrived —
     * an empty or truncated archive despite a 0 exit code. Only settle once
     * both have happened.
     */
    const tryFinish = () => {
      if (settled || !closeReceived || !stdoutEnded) return;
      settled = true;
      if (closeCode === 0) {
        resolve(Buffer.concat(chunks));
      } else {
        reject(new Error(stderr.trim() || `${binary} exited with code ${closeCode}.`));
      }
    };

    child.stdout.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        child.kill();
        fail(new Error(`Backup exceeds the ${maxBytes} byte limit.`));
        return;
      }
      chunks.push(chunk);
    });

    child.stdout.on('end', () => {
      stdoutEnded = true;
      tryFinish();
    });

    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', (error) => fail(describeSpawnError(binary, error)));

    // 'error' on a stream with no listener throws, taking down the whole
    // process rather than just failing this request. The size-cap path above
    // calls child.kill(), which can raise EPIPE/ECONNRESET on these streams
    // as the pipes tear down; route it into the same failure path instead.
    child.stdout.on('error', (error) => fail(error));
    child.stderr.on('error', (error) => fail(error));

    child.on('close', (code) => {
      closeReceived = true;
      closeCode = code;
      tryFinish();
    });

    if (input !== undefined) {
      // EPIPE is expected if the child refuses the input and exits early; the
      // close handler already owns that failure and reports the real stderr.
      child.stdin.on('error', () => {});
      child.stdin.end(input);
    }
  });
}

/** Everything the app keeps is a table in public. Sequences and indexes go with their tables. */
const CLEAR = `DO $clear$ DECLARE t record; BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('DROP TABLE public.%I CASCADE', t.tablename);
  END LOOP;
END $clear$;
`;

/**
 * Replace the database from an archive.
 *
 * pg_restore --clean drops only the tables the archive knows about, so a newer
 * table pointing at one of them blocked every older backup. Instead the archive
 * is turned into SQL, and that runs after clearing everything.
 *
 * The SQL is read out in full first, so a damaged archive is refused before
 * anything is touched, and --single-transaction with ON_ERROR_STOP means any
 * later failure leaves the existing data as it was.
 */
async function restoreDatabase(archive) {
  const sql = await capture('pg_restore', ['--no-owner', '-f', '-'], { input: archive, maxBytes: 4 * MAX_ARCHIVE_BYTES });
  await capture(
    'psql',
    [...connectionArgs(), '-X', '-q', '-v', 'ON_ERROR_STOP=1', '--single-transaction', '-f', '-'],
    { input: Buffer.concat([Buffer.from(CLEAR), sql]) }
  );
}

module.exports = { dumpDatabase, restoreDatabase, MAX_ARCHIVE_BYTES };
