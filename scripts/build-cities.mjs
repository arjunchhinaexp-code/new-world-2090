// Builds src/data/cities.json: the largest cities on Earth (GeoNames data via the
// all-the-cities package, CC BY 4.0). Each row is [name, countryCode, lng, lat, populationThousands].
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const cities = require('all-the-cities');

const COUNT = 2200;
const rows = cities
  .filter((c) => c.population >= 150000 && c.loc && c.loc.coordinates)
  .sort((a, b) => b.population - a.population)
  .slice(0, COUNT)
  .map((c) => [
    c.name,
    c.country,
    Math.round(c.loc.coordinates[0] * 1000) / 1000,
    Math.round(c.loc.coordinates[1] * 1000) / 1000,
    Math.round(c.population / 1000),
  ]);
writeFileSync(new URL('../src/data/cities.json', import.meta.url), JSON.stringify(rows));
console.log(`wrote ${rows.length} cities; smallest: ${rows[rows.length - 1][0]} (${rows[rows.length - 1][4]}k)`);
