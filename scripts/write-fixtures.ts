import { writeFileSync } from 'node:fs';
import { buildFixtures } from '../fixtures/build.ts';

for (const [name, recording] of Object.entries(buildFixtures())) {
  writeFileSync(new URL(`../fixtures/${name}.json`, import.meta.url), `${JSON.stringify(recording, null, 2)}\n`);
  console.log(`fixtures/${name}.json  ${recording.events.length} events`);
}
