export abstract class AgentProgram {
  protected readonly binary: string;
  protected readonly model: string | null;

  constructor(binary: string, model: string | null = null) {
    this.binary = binary;
    this.model = model;
  }
}
