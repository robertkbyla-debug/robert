// The real artist: one inexpensive multimodal request per look.
import Anthropic from '@anthropic-ai/sdk';
import { SHAPES, MOTIONS, MAX_COMMANDS } from './world.js';
import { BRIEF, describeWorld } from './artist-brief.js';
import { PIM, describeForPim } from './character-brief.js';

export const MODEL = 'claude-haiku-5-5';

const SYSTEM = `${BRIEF}

If the room is not rebuilt yet, or the glimpse shows it has clearly changed, give room. Otherwise set room to null, so that your changes stay. After giving room, use at most 2 commands; otherwise 1 to ${MAX_COMMANDS}.

Reply with:
- observation: one short sentence on what the glimpse felt like.
- thought: one short, plain, strange sentence that is shown on screen. A viewer who reads it should understand what you just changed and why. No art-world jargon.
- theme: your current intention, in one plain sentence. Repeat it unchanged until it is finished.
- room: the room as you read it from the picture, or null.
- commands: your changes, in order.`;

const obj = (properties) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
const str = { type: 'string' }, num = { type: 'number' };
const xyz = obj({ x: num, y: num, z: num });
const act = (action, rest) => obj({ action: { type: 'string', enum: [action] }, ...rest });

const SCHEMA = obj({
  observation: str,
  thought: str,
  theme: str,
  room: { anyOf: [{ type: 'null' }, obj({
    floor: num, ceiling: num, left: num, right: num,
    things: { type: 'array', items: obj({ id: str, shape: { type: 'string', enum: SHAPES }, box: { type: 'array', items: num }, standing: { type: 'boolean' }, depth: num, thickness: num }) },
  })] },
  commands: {
    type: 'array',
    items: {
      anyOf: [
        act('create', { id: str, shape: { type: 'string', enum: SHAPES }, position: xyz, size: xyz, rotation: xyz, color: str, glow: { type: 'boolean' }, motion: { type: 'string', enum: MOTIONS } }),
        act('copy', { id: str, of: str, position: xyz }),
        act('remove', { id: str }),
        act('restore', { id: str }),
        act('turn', { id: str, rotation: xyz }),
        act('animate', { id: str, motion: { type: 'string', enum: MOTIONS } }),
        act('move', { id: str, position: xyz }),
        act('resize', { id: str, size: xyz }),
        act('recolor', { id: str, color: str }),
        act('environment', { sky: str, horizon: str, light: str, intensity: num, fog: num }),
      ],
    },
  },
});

export class ArtistError extends Error {
  constructor(message, fatal = false) { super(message); this.fatal = fatal; } // fatal: trying again will not help
}

async function request(apiKey, body) {
  // Everything is passed explicitly, so the app can only ever use the key from its own .env file.
  // maxRetries is 0 so that one look is never more than one request.
  const client = new Anthropic({
    apiKey, authToken: null, maxRetries: 0, timeout: 45_000,
    baseURL: process.env.OTHER_ROOM_TEST_API ?? 'https://api.anthropic.com',
  });

  let response;
  try {
    response = await client.messages.create({ model: MODEL, ...body });
  } catch (error) {
    if (error instanceof Anthropic.AuthenticationError) throw new ArtistError('The API key was not accepted. Check it with "Add API Key".', true);
    if (error instanceof Anthropic.RateLimitError) throw new ArtistError('The AI service is busy or your account limit was reached. Trying again at the next look.');
    if (error instanceof Anthropic.APIConnectionError) throw new ArtistError('Could not reach the AI service. Check the internet connection.');
    if (error instanceof Anthropic.APIError) throw new ArtistError(`The AI service said: ${error.message.slice(0, 200)}`, error.status >= 400 && error.status < 500);
    throw error;
  }

  if (response.stop_reason !== 'end_turn') throw new ArtistError('The artist said nothing this time.');
  return response.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
}

export async function aiDecision(world, jpegBase64, apiKey, palette) {
  const text = await request(apiKey, {
    max_tokens: 4000,
    system: SYSTEM,
    output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
    messages: [{
      role: 'user',
      content: [
        { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: jpegBase64 } },
        { type: 'text', text: describeWorld(world, palette) },
      ],
    }],
  });
  try { return JSON.parse(text); } catch { throw new ArtistError('The artist said something unintelligible.'); }
}

// One answer from Pim, the character in the room.
export const pimAnswer = (world, turns, mood, apiKey) => request(apiKey, {
  max_tokens: 1500,
  system: `${PIM}\n\n${describeForPim(world, mood)}`,
  output_config: { effort: 'low' },
  messages: turns,
});
