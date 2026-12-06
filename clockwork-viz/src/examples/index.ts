// The example registry. Order here is the order shown in the selector.
import type { Example } from "./types";
import { pipelineExample } from "./pipeline";
import { flatExample } from "./flat";
import { bitonicExample } from "./bitonic";
import { bitonicFlatExample } from "./bitonic-flat";
import { arbiterChokingExample } from "./arbiter";

export type { Example } from "./types";

export const EXAMPLES: Example[] = [
    pipelineExample,
    bitonicExample,
    bitonicFlatExample,
    arbiterChokingExample,
    flatExample,
];

/** Look up an example by id, or return the first as a default. */
export function exampleById(id: string | null): Example {
    return EXAMPLES.find((e) => e.id === id) ?? EXAMPLES[0];
}
