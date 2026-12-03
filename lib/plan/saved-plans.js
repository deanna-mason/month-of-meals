// Plans saved after each approval: data/plans/<id>.json, so an approved week survives a server restart.
const fs = require('fs');
const path = require('path');

const PLANS_DIR = path.join(__dirname, '..', '..', 'data', 'plans');

// ids come from randomUUID; anything else is refused so a path can't escape the folder
const SAFE_ID = /^[a-zA-Z0-9-]{1,64}$/;

function savePlanFile(id, saved, dir = PLANS_DIR) {
  if (!SAFE_ID.test(String(id))) throw new Error(`not a plan id: ${id}`);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify({ ...saved, savedAt: new Date().toISOString() }, null, 2));
}

// a saved plan file that isn't JSON (cut short or edited by hand); the app's error handler answers it
class BadPlanFileError extends Error {}
const BAD_PLAN = "That saved plan can't be read.";

function loadPlanFile(id, dir = PLANS_DIR) {
  if (!SAFE_ID.test(String(id))) return null;
  const file = path.join(dir, `${id}.json`);
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new BadPlanFileError(`${file}: ${error.message}`);
  }
}

// a plan saved before weeks were a flat list of slots (they had blocks); it isn't migrated
const isOldPlan = saved => !!saved?.plan?.weeks?.[0]?.blocks;
const OLD_PLAN = 'This plan was made with an older version of the app. Start a new plan with the same preferences.';

module.exports = { savePlanFile, loadPlanFile, isOldPlan, OLD_PLAN, PLANS_DIR, BadPlanFileError, BAD_PLAN };
