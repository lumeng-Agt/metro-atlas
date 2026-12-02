import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
const cache=path.resolve('.cache');fs.mkdirSync(cache,{recursive:true});
const result=spawnSync(process.execPath,['node_modules/vite/bin/vite.js','build'],{stdio:'inherit',env:{...process.env,TMP:cache,TEMP:cache,TMPDIR:cache}});
process.exit(result.status??1);
