const fs = require('fs'); const path = require('path'); const { execFileSync } = require('child_process');
const dir = path.join(__dirname, '..', 'data', 'raw', 'usda');
const FILES = [
  'https://fdc.nal.usda.gov/fdc-datasets/FoodData_Central_sr_legacy_food_csv_2018-04.zip',
  'https://fdc.nal.usda.gov/fdc-datasets/FoodData_Central_foundation_food_csv_2026-04-30.zip'
];
(async () => {
  fs.mkdirSync(dir, { recursive: true });
  for (const url of FILES) {
    const zip = path.join(dir, path.basename(url));
    if (!fs.existsSync(zip)) {
      console.log('Downloading', url);
      const res = await fetch(url);
      if (!res.ok) throw new Error(`${res.status} for ${url}`);
      fs.writeFileSync(zip, Buffer.from(await res.arrayBuffer()));
    }
    // unzip into its own folder; -n never overwrites
    execFileSync('unzip', ['-n', '-q', zip, '-d', zip.replace(/\.zip$/, '')]);
  }
  console.log('USDA files in', dir);
})().catch(e => { console.error(e.message); process.exit(1); });
