'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'../..');
const workflow=fs.readFileSync(path.join(root,'.github/workflows/manual-bounded-nightly.yml'),'utf8');
assert.match(workflow,/chpcc-durability:/);
assert.doesNotMatch(workflow,/chp-durability:|run_target|chp_expected_version|chpcc_expected_version|TEST_EXPECTED_VERSION/);
for(const label of ['twenty','hundred','four-hundred']){
 const source=fs.readFileSync(path.join(__dirname,`chpcc-${label}-season-durability.spec.js`),'utf8');
 assert(source.includes('stagePortableImport(finalCompletedExport.text'),label);
 assert(source.includes("setInputFiles(stagedImport.path)"),label);
 assert(source.includes('finally {\n        await stagedImport.cleanup();'),label);
 assert(!source.includes('TEST_EXPECTED_VERSION'),label);
 assert(!source.includes('buffer: Buffer.from('),label);
}
const helper=fs.readFileSync(path.join(root,'tests/chpcc-release-candidate/chpcc-rc-helpers.js'),'utf8');
assert(helper.includes('if (expectedVersion) {'));
assert(!helper.includes("throw new Error('TEST_EXPECTED_VERSION is required.')"));
console.log('PASS CHPCC-only durability workflow, version-independent runs, disk-backed imports and cleanup');
