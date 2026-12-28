import assert from "node:assert/strict";
import { formatDate, formatDateShort, formatDateTime, formatDateTimeWithSeconds, formatTime } from "./dateFormat";

assert.equal(formatDate("2026-12-23"), "23/12/2026");
assert.equal(formatDate("2026-01-05"), "05/01/2026");
assert.equal(formatDate(new Date(2026, 2, 9, 14, 5, 7)), "09/03/2026");
assert.equal(formatDate(null), "—");
assert.equal(formatDate("invalid"), "—");

assert.equal(formatDateShort("2026-01-05"), "05/01");
assert.equal(formatDateTime(new Date(2026, 11, 23, 9, 4, 30)), "23/12/2026, 09:04");
assert.equal(formatDateTimeWithSeconds(new Date(2026, 11, 23, 9, 4, 30)), "23/12/2026, 09:04:30");
assert.equal(formatTime(new Date(2026, 11, 23, 9, 4, 30)), "09:04");

console.log("frontend dateFormat.test.ts: all assertions passed");
