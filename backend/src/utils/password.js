/** One floor for every place a password is set. Existing ones keep working. */
const MIN_PASSWORD_LENGTH = 10;

const isLongEnough = (password) =>
  typeof password === 'string' && password.trim().length >= MIN_PASSWORD_LENGTH;

const TOO_SHORT = `Use at least ${MIN_PASSWORD_LENGTH} characters for the password.`;

module.exports = { MIN_PASSWORD_LENGTH, isLongEnough, TOO_SHORT };
