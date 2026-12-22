import { make } from './make.js';

/** All memory blocks in a result, so that they change hands instead of being copied. */
function blocks(value, found = new Set()) {
  if (ArrayBuffer.isView(value)) found.add(value.buffer);
  else if (value && typeof value === 'object') for (const part of Object.values(value)) blocks(part, found);
  return found;
}

// The world outside is needed first. The page may still be loading its own code, so it asks when it is there.
const early = { outside: make.outside() };
onmessage = ({ data: name }) => {
  const result = early[name] ?? make[name]();
  postMessage({ name, result }, [...blocks(result)]);
};
