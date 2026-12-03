// A stand-in chat model: fakeModel([reply, …]) answers in order; fakeModel({ tool: [...] }) answers by the first
// bound tool. Each invoke returns a new AIMessage (the graph's reducer sets ids); `seen` records calls.
const { AIMessage } = require('@langchain/core/messages');

const call = (name, args, id = `id-${name}-${Math.random().toString(36).slice(2, 8)}`) => ({ name, args, id, type: 'tool_call' });
const says = (...calls) => new AIMessage({ content: '', tool_calls: calls });
const text = content => new AIMessage({ content });

function fakeModel(script) {
  const seen = [];
  const used = new Set();
  let n = 0;
  function fresh(reply) {
    const again = used.has(reply);
    used.add(reply);
    n++;
    const calls = (reply.tool_calls || []).map(c => ({ ...c, args: structuredClone(c.args), id: again ? `${c.id}-${n}` : c.id }));
    return new AIMessage({ content: reply.content, tool_calls: calls, additional_kwargs: reply.additional_kwargs || {} });
  }
  const inOrder = Array.isArray(script);
  const queue = inOrder ? [...script] : null;
  const queues = inOrder ? null : Object.fromEntries(Object.entries(script).map(([k, v]) => [k, [...v]]));
  function next(tools) {
    if (inOrder) {
      if (!queue.length) throw new Error(`fake model: no reply left (bound: ${tools.join(', ') || 'none'})`);
      return queue.shift();
    }
    const q = queues[tools[0]];
    if (!q?.length) throw new Error(`fake model: no reply scripted for ${tools[0] || 'no tools'}`);
    return q.length > 1 ? q.shift() : q[0];
  }
  const bound = tools => ({
    seen,
    bindTools: more => bound(more.map(t => t.name)),
    invoke: async messages => { seen.push({ tools, messages }); return fresh(next(tools)); }
  });
  return bound([]);
}

module.exports = { fakeModel, call, says, text };
