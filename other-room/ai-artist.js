// The real artist: one inexpensive multimodal request per look.
import Anthropic from '@anthropic-ai/sdk';
import { SHAPES, MOTIONS, MAX_COMMANDS } from './world.js';
import { BRIEF, describeWorld } from './artist-brief.js';

export const MODEL = 'claude-haiku-5-5';

const SYSTEM = `${BRIEF}

Use 1 to ${MAX_COMMANDS} commands.

Reply with:
- observation: one short sentence on what the glimpse felt like.
- thought: one short, plain, strange sentence that is shown on screen, about what you are doing and why. No art-world jargon.
- theme: your current obsession in a few words.
- commands: your changes, in order.`;

const obj = (properties) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
const str = { type: 'string' }, num = { type: 'number' };
const xyz = obj({ x: num, y: num, z: num });
const act = (action, rest) => obj({ action: { type: 'string', enum: [action] }, ...rest });

const SCHEMA = obj({
  observation: str,
  thought: str,
  theme: str,
  commands: {
    type: 'array',
    items: {
      anyOf: [
        act('create', { id: str, shape: { type: 'string', enum: SHAPES }, position: xyz, size: xyz, rotation: xyz, color: str, glow: { type: 'boolean' }, motion: { type: 'string', enum: MOTIONS } }),
        act('remove', { id: str }),
        act('move', { id: str, position: xyz }),
        act('resize', { id: str, size: xyz }),
        act('recolor', { id: str, color: str }),
        act('environment', { sky: str, horizon: str, ground: str, light: str, intensity: num, fog: num }),
      ],
    },
  },
});

export class ArtistError extends Error {
  constructor(message, fatal = false) { super(message); this.fatal = fatal; } // fatal: trying again will not help
}

export async function aiDecision(world, jpegBase64, apiKey, palette) {
  // Everything is passed explicitly, so the app can only ever use the key from its own .env file.
  // maxRetries is 0 so that one look is never more than one request.
  const client = new Anthropic({
    apiKey, authToken: null, maxRetries: 0, timeout: 45_000,
    baseURL: process.env.OTHER_ROOM_TEST_API ?? 'https://api.anthropic.com',
  });

  let response;
  try {
    response = await client.messages.create({
      model: MODEL,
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
  } catch (error) {
    if (error instanceof Anthropic.AuthenticationError) throw new ArtistError('The API key was not accepted. Check it with "Add API Key".', true);
    if (error instanceof Anthropic.RateLimitError) throw new ArtistError('The AI service is busy or your account limit was reached. Trying again at the next look.');
    if (error instanceof Anthropic.APIConnectionError) throw new ArtistError('Could not reach the AI service. Check the internet connection.');
    if (error instanceof Anthropic.APIError) throw new ArtistError(`The AI service said: ${error.message.slice(0, 200)}`, error.status >= 400 && error.status < 500);
    throw error;
  }

  if (response.stop_reason !== 'end_turn') throw new ArtistError('The artist said nothing this time.');
  try {
    return JSON.parse(response.content.filter((b) => b.type === 'text').map((b) => b.text).join(''));
  } catch {
    throw new ArtistError('The artist said something unintelligible.');
  }
}
