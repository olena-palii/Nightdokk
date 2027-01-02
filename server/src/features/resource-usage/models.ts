import { z } from 'zod';
import { Id } from '../../core/ids.ts';

const ContainerCeiling = z.object({ cpus: z.int(), memory_bytes: z.int() });

export const ContainerLoad = z.object({ cpu: z.number().nullable(), memory_bytes: z.int().nullable() });
export type ContainerLoad = z.infer<typeof ContainerLoad>;

const SessionLoad = z.object({ session_id: Id, current: ContainerLoad.nullable(), peak: ContainerLoad });

export const RunResources = z.object({ ceiling: ContainerCeiling.nullable(), sessions: z.array(SessionLoad) });
export type RunResources = z.infer<typeof RunResources>;

export const NAMED_SCHEMAS = { ContainerCeiling, ContainerLoad, SessionLoad, RunResources };
