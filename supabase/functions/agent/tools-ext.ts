// Tools contributed by individual views. Add a module, then spread it here.
import type { Tool } from './tools.ts';
import { FACTORY_TOOLS } from './tools-factory.ts';
import { REVIEW_TOOLS } from './tools-reviews.ts';
import { SKILL_TOOLS } from './tools-skills.ts';
import { BRIDGE_TOOLS } from './tools-bridge.ts';

export const EXTRA_TOOLS: Tool[] = [...FACTORY_TOOLS, ...REVIEW_TOOLS, ...SKILL_TOOLS, ...BRIDGE_TOOLS];
