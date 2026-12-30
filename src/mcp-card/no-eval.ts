/**
 * Apps forbid making code from text. The schema library would try it once and be reported for it,
 * so this is imported before anything that builds a schema.
 */
import * as z from 'zod';

z.config({ jitless: true });
