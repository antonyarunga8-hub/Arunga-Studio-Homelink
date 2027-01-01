// Registers one test account on the local lab server for the phone screenshots and prints
// "email password". The password is random and only exists on that temporary server.
import { randomBytes } from 'node:crypto';
const email = 'screenshots@example.test';
const password = 'a1' + randomBytes(12).toString('hex');
const res = await fetch('http://localhost:4000/api/v1/auth/register', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'X-HL-Client': 'native' },
  body: JSON.stringify({ email, password, displayName: 'Test account' }),
});
if (res.status !== 201) throw new Error(`register: ${res.status}`);
console.log(email, password);
