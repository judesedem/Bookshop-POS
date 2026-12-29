// Purpose: CLI helper ("npm run hash-password") that prints a scrypt password hash.
// Paste the printed hash into SHOP_PASSWORD_HASH inside your local server/.env file.
// Asks for the password at a hidden prompt, so it never lands in shell history or the process list.

import readline from 'node:readline';
import { hashPassword } from '../src/utils/password.js';

const MIN_PASSWORD_LENGTH = 8;

/**
 * Ask a question on the terminal without echoing what is typed.
 *
 * @param {string} question - Prompt text.
 * @returns {Promise<string>} The typed answer.
 */
function askHidden(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
      terminal: true,
    });
    // Why: readline echoes keystrokes through _writeToOutput; printing nothing hides the password.
    rl._writeToOutput = () => {};
    process.stdout.write(question);
    rl.question('', (answer) => {
      rl.close();
      process.stdout.write('\n');
      resolve(answer);
    });
  });
}

/**
 * Read the whole of standard input (for piped use, such as in scripts or CI).
 *
 * @returns {Promise<string>} Input with the trailing newline removed.
 */
async function readStdin() {
  let text = '';
  for await (const chunk of process.stdin) {
    text += chunk;
  }
  return text.replace(/\r?\n$/, '');
}

/**
 * Get the password from the hidden prompt, piped input, or (discouraged) a CLI argument.
 *
 * @returns {Promise<string | null>} The password, or null when the two entries differ.
 */
async function readPassword() {
  if (process.argv[2]) {
    console.error('Warning: a password given on the command line is saved in shell history.');
    console.error('Run "npm run hash-password" with no argument to type it at a hidden prompt.');
    return process.argv[2];
  }
  if (!process.stdin.isTTY) {
    return readStdin();
  }
  const first = await askHidden('Password: ');
  const second = await askHidden('Repeat password: ');
  return first === second ? first : null;
}

/**
 * Read the password and print its scrypt hash to stdout.
 *
 * @returns {Promise<void>}
 */
async function main() {
  const password = await readPassword();

  if (password === null) {
    console.error('The two passwords do not match. Nothing was printed.');
    process.exitCode = 1;
    return;
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    console.error(`Use at least ${MIN_PASSWORD_LENGTH} characters. Nothing was printed.`);
    process.exitCode = 1;
    return;
  }

  // Why: Only print the final hash (never echo the plaintext password back to the terminal).
  const hash = await hashPassword(password);
  console.log(hash);
}

main().catch((err) => {
  console.error('Failed to hash password:', err.message);
  process.exit(1);
});
