/**
 * Public statutory company statement, including ICO registration alongside the
 * company number while the registration is current.
 */
import { isIcoRegistrationCurrent, registeredCompanyLine } from "../lib/company-facts";

let passed = 0;
let failed = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) passed += 1;
  else failed += 1;
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`}`);
}

const current = new Date("2027-01-02T00:00:00Z");
const expiryDay = new Date("2027-01-06T12:00:00Z");
const expired = new Date("2027-01-07T00:00:00Z");
check("company line carries the ICO registration alongside the company number", registeredCompanyLine(undefined, current), "CYVRIX LIMITED is a private limited company registered in England and Wales, company number 15902542, ICO registration number ZC075683, based in Neath, Wales.");
check("registration remains current through the whole expiry date", [isIcoRegistrationCurrent(expiryDay), registeredCompanyLine(undefined, expiryDay).includes("ZC075683")], [true, true]);
check("ICO number is omitted once the registration expiry has passed", [isIcoRegistrationCurrent(current), isIcoRegistrationCurrent(expired), registeredCompanyLine(undefined, expired)], [true, false, "CYVRIX LIMITED is a private limited company registered in England and Wales, company number 15902542, based in Neath, Wales."]);
check("withheld registered office is still not printed", registeredCompanyLine("1 Private Road", current).includes("Private Road"), false);

console.log(`\n  ${passed} passed, ${failed} failed\n`);
process.exit(failed ? 1 : 0);
