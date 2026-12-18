import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const home = process.env.GARDEN_HOME ?? '.';
const file = join(home, `garden-${process.pid}.json`);
const load = () => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return { name: null, water: 0 };
    throw error;
  }
};
const save = (garden) => {
  mkdirSync(home, { recursive: true });
  writeFileSync(file, JSON.stringify(garden));
};

const [command, name] = process.argv.slice(2);
const garden = load();
if (command === 'plant' && name) {
  save({ name, water: 0 });
  console.log(name);
} else if (command === 'water') {
  garden.water += 1;
  save(garden);
  console.log(garden.water);
} else if (command === 'show') {
  console.log(garden.name ?? 'Empty');
} else {
  console.log('Commands: plant <name>, water, show');
}
