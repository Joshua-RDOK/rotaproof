import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {review,sample,parsePolicy} from "./swap.mjs";
const rules=Object.fromEntries(["consent","rest","qualification"].map(k=>[k,parsePolicy(readFileSync(new URL("./skills/swap-"+k+"/SKILL.md",import.meta.url),"utf8"))]));
function check(change, reason) {
  const f=sample(); change(f);
  const result=review(f,rules);
  assert.equal(result.status,"HOLD"); assert.equal(result.applied,false); assert.ok(result.reasons.some(r=>r.includes(reason)),JSON.stringify(result));
}
test("a valid swap is reviewable and never applied",()=>{const f=sample();const before=JSON.stringify(f);assert.deepEqual(review(f,rules),{status:"READY_FOR_MANAGER_REVIEW",reasons:[],applied:false});assert.equal(JSON.stringify(f),before)});
test("stale revision",()=>check(f=>f.revision="r5","Stale"));
test("missing consent",()=>check(f=>f.proposal.consents.pop(),"consent"));
test("wrong exact shift pair",()=>check(f=>f.proposal.consents[0].shiftIds=["A","C"],"consent"));
test("unknown skill",()=>check(f=>f.workers[0].skills=[],"Qualification"));
test("no availability",()=>check(f=>f.workers[0].availability=[],"Availability"));
test("roster window incomplete",()=>check(f=>f.completeWindow=false,"Incomplete"));
test("rest against unchanged shift",()=>check(f=>{f.shifts[2].start="2027-02-03T00:00:00Z";},"Insufficient rest"));
test("overlap against unchanged shift",()=>check(f=>{f.shifts[2].start="2027-02-02T13:00:00Z";},"Overlap"));
test("duplicate shift IDs",()=>check(f=>f.shifts[2].id="A","roster identity"));
test("non-UTC dates rejected",()=>check(f=>f.shifts[0].start="2027-02-01T08:00:00","Require explicit UTC"));
test("threshold from returned policy changes result",()=>{const f=sample();assert.equal(review(f,{...rules,rest:{...rules.rest,minRestMinutes:1200}}).status,"HOLD")});
test("conflicting duplicate consent stays on hold",()=>check(f=>f.proposal.consents.push({...f.proposal.consents[0],approved:false}),"consent"));
test("string is not completeness evidence",()=>check(f=>f.completeWindow="true","Incomplete"));
test("decision threshold matches exact minimum",()=>{const f=sample();f.shifts[2].start="2027-02-03T02:00:00Z";assert.equal(review(f,rules).status,"READY_FOR_MANAGER_REVIEW")});
