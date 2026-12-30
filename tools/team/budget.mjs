// Reserve synchronously before every HTTP attempt, including parallel calls.
// UTF-8 bytes are a conservative fallback for byte-based tokenizers.
export function promptSize(messages) {
  return 32 + messages.reduce((n,m)=>n+16+Buffer.byteLength(m.content),0);
}

export function createBudget(limit=500000) {
  if (!Number.isSafeInteger(limit) || limit<1) throw Error('Invalid --tokens');
  const ledger={limit, charged:0, reported:0, attempts:[]};
  function reserve(messages, requested, model, role) {
    const input=promptSize(messages);
    const output=Math.min(requested,limit-ledger.charged-input);
    if(output<Math.min(128,requested)) throw Error('Token budget exhausted before '+role);
    const entry={role,model,input,output,charged:input+output,status:'pending'};
    ledger.attempts.push(entry);
    ledger.charged+=entry.charged;
    let done=false;
    return {output,finish(status,usage){
      if(done) return;
      done=true;
      entry.status=status;
      const total=usage?.total_tokens ?? (usage?.prompt_tokens+usage?.completion_tokens);
      if(Number.isSafeInteger(total) && total>0){
        ledger.reported+=total;
        ledger.charged+=total-entry.charged;
        entry.charged=total;
        entry.measured=true;
      }
    }};
  }
  return {ledger,reserve};
}
