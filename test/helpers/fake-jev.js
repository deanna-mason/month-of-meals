// A stand-in `send` for pickRecipes: fakeJev() picks r1; fakeJev(choose) answers per question;
// fakeJev('error'|'timeout') throws. `requests` records every body.
function fakeJev(script = () => 'r1') {
  const requests = [];
  const send = async body => {
    requests.push(body);
    if (script === 'error') throw new Error('JEV 500: down');
    if (script === 'timeout') throw Object.assign(new Error('aborted'), { name: 'TimeoutError' });
    const answers = {};
    for (const [key, q] of Object.entries(body.questions)) {
      const a = script(q, key, body);
      if (a == null) continue;
      if (typeof a === 'object') { answers[key] = a; continue; }
      const probabilities = Object.fromEntries(Object.keys(q.criteria).map(r => [r, r === a ? 0.8 : 0.2 / (Object.keys(q.criteria).length - 1)]));
      answers[key] = { choice: a, confidence: 0.8, probabilities };
    }
    return { model: 'jev-fake', answers, usage: { input_tokens: 1, output_tokens: 1 } };
  };
  send.requests = requests;
  return send;
}

module.exports = { fakeJev };
