// Region and maxInstances for every function. Options apply only to functions defined AFTER this
// runs, so every module that defines a function imports this file first (a function defined
// before setGlobalOptions silently lands in the SDK's default region).
import { setGlobalOptions } from 'firebase-functions/v2';
import { DEFAULT_MAX_INSTANCES, FUNCTIONS_REGION } from './config.ts';

setGlobalOptions({ region: FUNCTIONS_REGION, maxInstances: DEFAULT_MAX_INSTANCES });
