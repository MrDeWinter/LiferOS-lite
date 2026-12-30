import assert from 'node:assert/strict';
import { eveningFrom, morningFrom } from 'TEMPLE/companion';
import { resultBlock } from 'LIB/business';
import { spokenPart } from 'LIB/odin/voice';
import { spokenText } from 'LIB/voice/voiceIO';

// ---- Reading an agent's answer ----
assert.deepEqual(resultBlock('Here you go:\n```liferos-result\n{"focus": "A"}\n```'), { focus: 'A' }, 'a liferos-result block');
assert.deepEqual(resultBlock('```json\n{"focus": "B"}\n```'), { focus: 'B' }, 'a json block, for agents that don’t follow the format');
assert.deepEqual(resultBlock('{"focus": "C"}'), { focus: 'C' }, 'bare JSON');
assert.deepEqual(resultBlock('```liferos-result\n{"wins": "line one\nline two"}\n```'), { wins: 'line one\nline two' }, 'real line breaks inside strings (Paperclip stores them so)');
assert.deepEqual(resultBlock('```liferos-result\n{"a": 1}\n```\nlater\n```liferos-result\n{"a": 2}\n```'), { a: 2 }, 'the last block wins');
assert.equal(resultBlock('No JSON here.'), null);
assert.equal(resultBlock('[1, 2]'), null, 'only objects');

// ---- The morning preview from a talk ----
assert.deepEqual(morningFrom({ focus: ' Finish the import ', tasks: ['A', '', 'B', 'C', 'D'], feel: 'calm' }), { focus: 'Finish the import', tasks: ['A', 'B', 'C'], feel: 'calm' }, 'trimmed, at most three things');
assert.equal(morningFrom({ focus: '', tasks: [], feel: '' }), null, 'nothing said: no draft');
assert.equal(morningFrom(null), null);
assert.equal(morningFrom({ focus: 'x'.repeat(500) })!.focus.length, 300, 'kept to the field’s size');

// ---- The evening review from a talk ----
assert.deepEqual(eveningFrom({ done: [1, 3, 9, 'x'], wins: 'Shipped', misses: '', grateful: 'Ana', mood: 4 }, 3), { done: [true, false, true], wins: 'Shipped', misses: '', grateful: 'Ana', mood: 4 }, 'numbers become the morning’s things; out-of-range ones are dropped');
assert.equal(eveningFrom({ done: [], mood: 9, wins: 'W' }, 2)!.mood, 0, 'a mood outside 1–5 is “not said”');
assert.deepEqual(eveningFrom({ done: [2], wins: 'W' }, 0)!.done, [], 'no morning things: nothing done');
assert.equal(eveningFrom({ done: [], wins: '', mood: 0 }, 3), null, 'nothing said: no draft');

// ---- What the chat shows of a journal message ----
const sent = 'Let’s plan my day.\n\n_(From the journal in LiferOS: a spoken conversation.)_\n\n**Me**: Sam.';
assert.deepEqual(spokenPart(sent), { text: 'Let’s plan my day.', byVoice: false, from: 'journal' });
assert.deepEqual(spokenPart('Show me Malta\n\n_(Said to Odin by voice; the globe is at …)_'), { text: 'Show me Malta', byVoice: true, from: 'odin' });
assert.deepEqual(spokenPart('Just a message'), { text: 'Just a message', byVoice: false, from: null });

// ---- What's read out ----
assert.equal(spokenText('**Good** morning! See [this](https://x.y).'), 'Good morning! See this.');
assert.equal(spokenText('```liferos-result\n{"a":1}\n```'), '', 'a block alone has nothing to say');

console.log('companion rules: all passed');
