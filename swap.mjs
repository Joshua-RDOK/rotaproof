const minute = 60000;

function timestamp(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(value)) throw new Error("Require explicit UTC date-time");
  const n = Date.parse(value);
  if (!Number.isFinite(n) || new Date(n).toISOString().replace(".000Z", "Z") !== value) throw new Error("Invalid date-time");
  return n;
}
function interval(o) {
  const start = timestamp(o.start), end = timestamp(o.end);
  if (end <= start) throw new Error("Invalid interval");
  return [start, end];
}
const unique = (values) => new Set(values).size === values.length;
const samePair = (x,y) => Array.isArray(x) && x.length === 2 && unique(x) && x.every(id=>y.includes(id));

export function review(input, rules) {
  const reasons = [];
  const hold = (reason) => reasons.push(reason);
  const out = () => ({status: reasons.length ? "HOLD" : "READY_FOR_MANAGER_REVIEW", reasons: [...new Set(reasons)], applied:false});
  try {
    const {consent, rest, qualification} = rules;
    if (consent.rule !== "consent" || consent.requireBoth !== true || consent.requireExactShiftIds !== true || consent.requireCurrentRevision !== true ||
        rest.rule !== "rest" || !Number.isInteger(rest.minRestMinutes) || rest.minRestMinutes < 0 ||
        rest.requireCompleteWindow !== true || rest.requireExplicitAvailability !== true ||
        qualification.rule !== "qualification" || qualification.requireAllSkills !== true || qualification.managerApprovalRequired !== true) throw new Error("Missing or unsupported policy");
    const {revision, completeWindow, shifts, workers, proposal} = input;
    if (typeof revision !== "string" || !revision || !Array.isArray(shifts) || !Array.isArray(workers) || !unique(shifts.map(x=>x.id)) || !unique(workers.map(x=>x.id))) throw new Error("Invalid roster identity");
    shifts.forEach(interval);
    if (completeWindow !== true) hold("Incomplete roster window");
    if (proposal.revision !== revision) hold("Stale proposal revision");
    if (!Array.isArray(proposal.shiftIds) || proposal.shiftIds.length !== 2 || !unique(proposal.shiftIds)) throw new Error("Two distinct existing shifts required");
    const [a,b] = proposal.shiftIds.map(id=>shifts.find(s=>s.id===id));
    if (!a || !b || a.worker===b.worker) throw new Error("Two distinct workers and existing shifts required");
    if (!Array.isArray(proposal.originalWorkers) || proposal.originalWorkers.length !== 2 || proposal.originalWorkers[0]!==a.worker || proposal.originalWorkers[1]!==b.worker) hold("Original assignments mismatch");
    for (const id of [a.worker,b.worker]) {
      const records = (proposal.consents??[]).filter(c=>c.worker===id && c.revision===revision);
      const match = records.length === 1 && records.some(c=>c.revision===revision &&
        c.approved===true && samePair(c.shiftIds, proposal.shiftIds) &&
        Array.isArray(c.originalWorkers) && c.originalWorkers[0]===a.worker && c.originalWorkers[1]===b.worker && c.shiftIds[0]===a.id && c.shiftIds[1]===b.id);
      if (!match) hold("Missing or stale exact consent: "+id);
    }
    const proposed = shifts.map(s=>s.id===a.id?{...s,worker:b.worker}:s.id===b.id?{...s,worker:a.worker}:{...s});
    for (const s of [proposed.find(s=>s.id===a.id), proposed.find(s=>s.id===b.id)]) {
      const w=workers.find(w=>w.id===s.worker);
      if (!w || !Array.isArray(w.skills) || !Array.isArray(s.skills) || !s.skills.every(skill=>w.skills.includes(skill))) hold("Qualification not established: "+s.id);
      const [start,end]=interval(s);
      // Complete single interval required by this conservative example.
      const available=Array.isArray(w?.availability) && w.availability.some(av=>{ const [lo,hi]=interval(av); return lo<=start && hi>=end; });
      if (!available) hold("Availability not established: "+s.id);
    }
    for (const id of [a.worker,b.worker]) {
      const seq = proposed.filter(s=>s.worker===id).sort((a,b)=>interval(a)[0]-interval(b)[0]);
      for(let i=1;i<seq.length;i++) {
        const gap=(interval(seq[i])[0]-interval(seq[i-1])[1])/minute;
        if(gap<0) hold("Overlap: "+id+" "+seq[i-1].id+"/"+seq[i].id);
        else if(gap<rest.minRestMinutes) hold("Insufficient rest: "+id+" "+seq[i-1].id+"/"+seq[i].id);
      }
    }
    return out();
  } catch(e) { hold("Invalid or missing data: "+e.message); return out(); }
}

export function sample() {
  const a={id:"A",worker:"worker-1",start:"2027-02-01T08:00:00Z",end:"2027-02-01T14:00:00Z",skills:["front-desk"]};
  const b={id:"B",worker:"worker-2",start:"2027-02-02T08:00:00Z",end:"2027-02-02T14:00:00Z",skills:["front-desk"]};
  const c={id:"C",worker:"worker-1",start:"2027-02-03T08:00:00Z",end:"2027-02-03T14:00:00Z",skills:["front-desk"]};
  const workers=["worker-1","worker-2"].map(id=>({id,skills:["front-desk"],availability:[{start:"2027-02-01T00:00:00Z",end:"2027-02-04T00:00:00Z"}]}));
  const consent={revision:"r4",shiftIds:["A","B"],originalWorkers:["worker-1","worker-2"],approved:true};
  return {revision:"r4",completeWindow:true,shifts:[a,b,c],workers,proposal:{revision:"r4",shiftIds:["A","B"],originalWorkers:["worker-1","worker-2"],consents:workers.map(w=>({...consent,worker:w.id}))}};
}

export function parsePolicy(text) {
  const hits=[...text.matchAll(/^POLICY_JSON=(\{[^\n]+\})\s*$/gm)];
  if(hits.length!==1) throw new Error("Exactly one rule record required");
  return JSON.parse(hits[0][1]);
}
