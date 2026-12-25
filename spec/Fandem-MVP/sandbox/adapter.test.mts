import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createSandbox, UnknownResult } from "./adapter.mts";

test("each studio has 30 independent conversations, including old unread messages",()=>{
  const box=createSandbox(), a=box.channel("studio-a"), b=box.channel("studio-b");
  for (const port of [a,b]) {
    const list=port.list();
    assert.equal(new Set(list.map(c=>c.id)).size,30);
    assert.equal(list.filter(c=>c.unread).length,10);
    assert.equal(list[0].unread,true);
    assert.equal(port.history("c01")[0].sentAt,"2026-12-01T08:00:00.000Z");
    assert.deepEqual(port.list(),list);
    assert.equal(port.changesSince(0).length,30);
  }
  assert.notEqual(a.history("c01")[0].text,b.history("c01")[0].text);
});
test("same local identifiers in different accounts stay separate",()=>{
  const box=createSandbox(),a=box.channel("studio-a"),b=box.channel("studio-b");
  const x=a.send({chatId:"c01",commandId:"once",text:"A"});
  assert.equal(b.receipt("once"),null);
  const y=b.send({chatId:"c01",commandId:"once",text:"B"});
  assert.equal(x.messageId,y.messageId);
  assert.notEqual(x.account,y.account);
  x.text="changed";
  assert.equal(a.receipt("once")?.text,"A");
  assert.equal(b.receipt("once")?.text,"B");
});
test("one lost acknowledgement, one provider message even after restart",()=>{
  const box=createSandbox(),a=box.channel("studio-a");
  box.loseNextResponse("studio-a");
  const cmd={commandId:"try-1",chatId:"c02",text:"Уточню время."};
  assert.throws(()=>a.send(cmd),UnknownResult);
  const resumed=createSandbox(box.save()).channel("studio-a");
  assert.equal(resumed.receipt("try-1")?.text,cmd.text);
  assert.deepEqual(resumed.send(cmd),resumed.receipt("try-1"));
  assert.equal(resumed.history("c02").filter(x=>x.direction==="out").length,1);
  assert.throws(()=>resumed.send({...cmd,text:"Другой текст"}),/COMMAND_CONFLICT/);
  assert.throws(()=>resumed.send({...cmd,chatId:"c03"}),/COMMAND_CONFLICT/);
});
test("gap sends C twice but the history has A, B and C only once",()=>{
  const box=createSandbox(),a=box.channel("studio-a"),b=box.channel("studio-b");
  const signal=box.simulateGap("studio-a");
  assert.deepEqual(signal.map(x=>x.seq),[33,33]);
  assert.deepEqual(a.changesSince(30).map(x=>x.seq),[31,32,33]);
  assert.equal(b.changesSince(30).length,0);
  assert.equal(a.history("c01").length,4);
  assert.equal(a.changesSince(33).length,0);
});
test("bad commands and impossible cursors do not change the provider",()=>{
  const box=createSandbox(),a=box.channel("studio-a"),s=box.save();
  assert.throws(()=>a.send({commandId:"k",chatId:"c01",text:" "}),/BAD_COMMAND/);
  assert.throws(()=>a.history("other"),/UNKNOWN_CHAT/);
  assert.throws(()=>a.changesSince(333),/BAD_CURSOR/);
  assert.throws(()=>createSandbox("{}"),/BAD_SNAPSHOT/);
  assert.equal(box.save(),s);
});

// Only a check of the fixed, unquoted examples, not an import parser for the CRM.
function fixture(name:string){
  const [header,...lines]=readFileSync(new URL("../fixtures/"+name,import.meta.url),"utf8").trim().split(/\r?\n/);
  assert.equal(header,"account,external_id,kind,parent_id,occurred_at,currency,amount_minor");
  return lines.map(line=>{
    const row=line.split(",");
    assert.equal(row.length,7);
    assert.equal(row[5],"USD");
    assert.ok(Number.isSafeInteger(Number(row[6])));
    assert.ok(Number.isFinite(Date.parse(row[4])));
    return row;
  });
}
test("fixture control totals, repeats, cross-account collision and negative imports",()=>{
  const [s1,s2,copy]=fixture("01-sales-a.csv"),[refund]=fixture("02-refund-a.csv"),[other]=fixture("03-sales-b.csv");
  assert.deepEqual(copy,s1);
  assert.notEqual(s1[1],s2[1]);
  assert.equal(s1[4].slice(0,16),s2[4].slice(0,16));
  assert.equal(refund[3],s1[1]);
  assert.equal(Number(s1[6])+Number(s2[6]),4000);
  assert.equal(Number(s1[6])+Number(s2[6])+Number(refund[6]),2000);
  assert.equal(other[1],s1[1]);
  assert.notEqual(other[0],s1[0]);
  assert.equal(Number(other[6]),7000);
  const invalid=fixture("04-invalid-a.csv"), [conflict]=fixture("05-conflict-a.csv");
  assert.equal(new Set(invalid.map(x=>x[0])).size,2);
  assert.equal(conflict[1],s1[1]);
  assert.notEqual(conflict[6],s1[6]);
});
