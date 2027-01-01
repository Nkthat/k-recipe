import {freeze,run} from './world-food-stage37-benchmark.mjs';
import {report} from './world-food-stage37-report.mjs';
const [mode,arg,port]=process.argv.slice(2);try{if(mode==='freeze'&&arg)await freeze(arg);else if(mode==='run'&&arg)await run(arg,port??'8000');else if(mode==='report')await report();else throw Error('freeze input | run label [8000|8001] | report');}catch(e){console.error(e.message);process.exitCode=1;}
