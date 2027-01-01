export interface NodeStates {
  isRecovered(nodeId: string): boolean;
  isDown(nodeId: string): boolean;
  runsAtOnce(nodeId: string): number;
  requireAvailable(nodeId: string): Promise<void>;
}
