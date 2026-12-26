// The conversation with Pim. "ask" is how the page reaches the AI; without it Pim has a few answers of its own.
const ACTIONS = ['none', 'wave', 'hop', 'dance', 'nod', 'shake', 'sit', 'come', 'away', 'go', 'hide', 'look'];
const pick = (list) => list[Math.floor(Math.random() * list.length)];

// "[go sofa] Fine." becomes an action, its target and the words. An unfinished bracket is not shown yet.
export function readReply(text) {
  const [, action, target] = /^\s*\[(\w+)(?:\s+([a-z0-9-]+))?\]/i.exec(text) ?? [];
  const words = text.replace(/^\s*\[[^\]]*(\]|$)\s*/, '').trim().slice(0, 300);
  return { action: ACTIONS.includes(action?.toLowerCase()) ? action.toLowerCase() : 'none', target, words };
}

const SCRIPT = [
  [/\b(hi|hello|hey|salam|marhaba)\b/i, ['[wave] Hello. You are the one on the other side, yes?', '[wave] Hello! Mind the furniture, it has been restless.']],
  [/\bdanc/i, ['[dance] Only because nobody else is watching.', '[dance] This is my one dance.']],
  [/\bjump|hop\b/i, ['[hop] Like this?']],
  [/\bsit\b/i, ['[sit] Finally. A sensible idea.']],
  [/\b(come|closer|here)\b/i, ['[come] Coming. Do not breathe on the glass.']],
  [/\b(go away|leave|back off)\b/i, ['[away] Fine. I will be over there.']],
  [/\bhide\b/i, ['[hide *] You never saw me.']],
  [/\b(wave)\b/i, ['[wave] Like this?']],
  [/\b(who|what) are you|your name\b/i, ['[nod] I am Pim. I live here. In demo mode I only know a few sentences.']],
  [/\b(sofa|chair|bed|table|lamp|window|furniture|room|artist)\b/i, ['[go *] This one? It was somewhere else a minute ago.', '[look *] The artist moves things. I just live here.']],
  [/\b(bye|goodbye|good night)\b/i, ['[wave] Goodbye. I will keep the room warm.']],
  [/\?/, ['[shake] I do not know. I am only a demo of myself.', '[nod] Yes. Probably. Ask me again later.']],
  [/./, ['[nod] Go on, I am listening.', '[none] In here, that means something else entirely.', '[look *] Hm. Tell that to the furniture.']],
];

export function setUpTalk({ form, input, pim, things, ask }) {
  let busy = false, turns = [];
  const button = form.querySelector('button');
  const anything = () => { const ids = things(); return ids.length ? pick(ids) : 'nothing'; };

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const message = input.value.trim().slice(0, 300);
    if (!message || busy) return;
    input.value = '';
    busy = button.disabled = true;
    pim.think();
    try {
      let moved = false;
      const show = (text, unfinished) => {
        const { action, target, words } = readReply(text);
        if (!moved && /^\s*\[[^\]]*\]/.test(text)) { moved = true; pim.perform(action, target); }
        if (words) pim.say(words, unfinished);
      };
      const answer = await ask([...turns, { role: 'user', content: message }], (text) => show(text, true))
        ?? await new Promise((done) => setTimeout(done, 500, pick(SCRIPT.find(([words]) => words.test(message))[1]).replace('*', anything())));
      show(answer, false);
      turns = [...turns, { role: 'user', content: message }, { role: 'assistant', content: answer.slice(0, 600) }].slice(-10);
    } catch (error) {
      pim.say(error.words ?? 'I lost the thread. Say that again?');
    } finally { busy = button.disabled = false; }
  });
  return { forget() { turns = []; } };
}
