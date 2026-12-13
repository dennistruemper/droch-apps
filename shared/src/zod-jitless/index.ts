import { config } from "zod";

// Browser entries import this module first, before any module that builds a schema.
// Zod probes `new Function` when it builds an object schema unless `jitless` is set,
// and the Content-Security-Policy reports that probe as a violation even though Zod
// recovers. This is the one deliberate import-time effect: it must precede the
// schema modules, which ordinary function calls in the entry cannot.
config({ jitless: true });
