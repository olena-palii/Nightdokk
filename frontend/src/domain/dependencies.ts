import type { BoardTask, Ticket } from './types';

export function dependencyRefusal(
  tasks: readonly BoardTask[],
  projectOf: (task: BoardTask) => string,
  taskId: string,
  dependencyId: string,
): string | null {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const task = byId.get(taskId);
  const dependency = byId.get(dependencyId);
  if (!task || !dependency) throw new Error(`Unknown task ${task ? dependencyId : taskId}`);
  if (task.id === dependency.id) return `${task.key} cannot wait for itself.`;
  if (projectOf(task) !== projectOf(dependency)) {
    return `${task.key} can only wait for tasks of its own project, and ${dependency.key} is in another.`;
  }
  if (task.waitsFor.includes(dependency.id)) return `${task.key} already waits for ${dependency.key}.`;
  const path = waitPath(byId, dependency.id, task.id);
  if (path) {
    const chain = path.map((id) => byId.get(id)?.key ?? id).join(' → ');
    return `${dependency.key} already waits for ${task.key} (${chain}), so this would make a circle.`;
  }
  return null;
}

function waitPath(byId: ReadonlyMap<string, BoardTask>, fromId: string, toId: string): string[] | null {
  const previous = new Map<string, string | null>([[fromId, null]]);
  const queue = [fromId];
  for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
    if (id === toId) {
      const path: string[] = [];
      for (let step: string | null = id; step !== null; step = previous.get(step) ?? null) path.unshift(step);
      return path;
    }
    for (const next of byId.get(id)?.waitsFor ?? []) {
      if (!previous.has(next)) {
        previous.set(next, id);
        queue.push(next);
      }
    }
  }
  return null;
}

export function openDependencies(
  task: BoardTask,
  tasksById: ReadonlyMap<string, BoardTask>,
  isDone: (task: BoardTask) => boolean,
): BoardTask[] {
  return task.waitsFor
    .map((id) => {
      const dependency = tasksById.get(id);
      if (!dependency) throw new Error(`Task ${task.id} waits for unknown task ${id}`);
      return dependency;
    })
    .filter((dependency) => !isDone(dependency));
}

export function dependents(task: BoardTask, tasks: readonly BoardTask[]): BoardTask[] {
  return tasks.filter((other) => other.waitsFor.includes(task.id));
}

export function blockedTaskCount(taskId: string, tasks: readonly BoardTask[], isDone: (task: BoardTask) => boolean): number {
  const visited = new Set<string>();
  const queue = [taskId];
  for (let current = queue.shift(); current !== undefined; current = queue.shift()) {
    for (const other of tasks) {
      if (other.waitsFor.includes(current) && !visited.has(other.id) && !isDone(other)) {
        visited.add(other.id);
        queue.push(other.id);
      }
    }
  }
  return visited.size;
}

export function relatedTickets(ticket: Ticket, tickets: readonly Ticket[]): Ticket[] {
  return tickets.filter((other) => ticket.relatedTo?.includes(other.id) || other.relatedTo?.includes(ticket.id));
}

export function relationRefusal(ticket: Ticket, other: Ticket, tickets: readonly Ticket[]): string | null {
  if (ticket.id === other.id) return `${ticket.key} cannot be related to itself.`;
  if (relatedTickets(ticket, tickets).some(({ id }) => id === other.id)) return `${ticket.key} is already related to ${other.key}.`;
  return null;
}
