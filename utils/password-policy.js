import HttpError from "#utils/http-error.js";

/**
 * Password policy (OWASP ASVS 2.1): 12+ characters, at most 72 bytes (bcrypt
 * silently ignores anything longer), with upper- and lower-case letters, a digit and
 * a symbol, and not containing the username. The dashboard's user form enforces the
 * same rules.
 */
export const PASSWORD_RULES = Object.freeze({ minLength: 12, maxBytes: 72 });

export function passwordProblems(password, { username } = {}) {
  const problems = [];
  if (typeof password !== "string") return ["Password is required"];
  if (password.length < PASSWORD_RULES.minLength) problems.push(`at least ${PASSWORD_RULES.minLength} characters`);
  if (Buffer.byteLength(password, "utf8") > PASSWORD_RULES.maxBytes) problems.push(`at most ${PASSWORD_RULES.maxBytes} bytes`);
  if (!/[a-z]/.test(password)) problems.push("a lower-case letter");
  if (!/[A-Z]/.test(password)) problems.push("an upper-case letter");
  if (!/\d/.test(password)) problems.push("a digit");
  if (!/[^A-Za-z0-9]/.test(password)) problems.push("a symbol");
  if (username && username.length >= 3 && password.toLowerCase().includes(username.toLowerCase())) {
    problems.push("not containing the username");
  }
  return problems;
}

/** Throws 400 with a readable message when the password does not meet the policy. */
export function assertPasswordPolicy(password, context) {
  const problems = passwordProblems(password, context);
  if (problems.length) throw new HttpError(400, `Password must have ${problems.join(", ")}.`);
}
