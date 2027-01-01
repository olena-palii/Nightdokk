export const MAX_LINE_BYTES = 8388608;

export interface components {
  schemas: {
    ArtifactCopy: {
      source: string;
      target: string;
    };
    AttachmentName: {
      session: string;
      name: string;
    };
    AttachmentPiece: {
      session: string;
      name: string;
      offset: number;
      content: string;
    };
    Availability: {
      available: boolean;
    };
    BranchFetch: {
      project: string;
      workspace: components['schemas']['Place'];
      branch: string;
      checked: string | null;
    };
    BranchFetched: {
      changed: boolean;
      head: string;
    };
    BranchHead: {
      head: string;
    };
    BranchPushOrder: {
      project: string;
      url: string;
      branch: string;
      commit: string;
    };
    CancelMessage: {
      cancel: number;
    };
    Ceiling: {
      cpus: number;
      memory_bytes: number;
    };
    ChangesAnswer: {
      found: boolean;
    };
    CheckId: {
      check: string;
    };
    CheckInfo: {
      name: string;
      outcome: 'passed' | 'failed' | 'broken' | 'pending';
      url: string | null;
      may_be_required: boolean;
    };
    CloneOrder: {
      project: string;
      worktree: string | null;
      branch: string;
      workspace: components['schemas']['Place'];
    };
    CommitCloneOrder: {
      project: string;
      commit: string;
      workspace: components['schemas']['Place'];
    };
    ContainerId: {
      container: string;
    };
    ContainerOrder: {
      attempt: string;
      owner: components['schemas']['Place'];
      workspace: components['schemas']['Place'];
      image: string;
      command: string[];
      provider: string | null;
      hosts: string[];
      needs_graphics: boolean;
    };
    ContainerState: {
      id: string;
      attempt: string | null;
      session: string;
      running: boolean;
      started: boolean;
      network_open: boolean;
      exit_code: number | null;
    };
    ContainerStates: {
      containers: components['schemas']['ContainerState'][];
    };
    Echo: {
      lines: string[];
      repeat: number;
    };
    ErrorKind:
      | 'node_timeout'
      | 'node_unavailable'
      | 'no_such_container'
      | 'branch_moved'
      | 'vcs'
      | 'remote'
      | 'disk_full'
      | 'invalid_request'
      | 'not_supported'
      | 'not_ready'
      | 'failed';
    Failure: {
      kind: components['schemas']['ErrorKind'];
      message: string;
      problem: components['schemas']['RemoteProblem'] | null;
    };
    FailureMessage: {
      id: number;
      error: components['schemas']['Failure'];
    };
    FileNames: {
      names: string[];
    };
    FilePiece: {
      version: string;
      content: string;
      is_last: boolean;
    };
    FileRequest: {
      session: string;
      path: string;
      offset: number;
      size: number;
    };
    FolderAnswer: {
      exists: boolean;
      readable: boolean;
    };
    FolderPath: {
      path: string;
    };
    FoundSecret: {
      rule: string;
      where: string;
    };
    FreeSpace: {
      free_bytes: number;
    };
    FromExecutor:
      | components['schemas']['HelloMessage']
      | components['schemas']['LineMessage']
      | components['schemas']['ResultMessage']
      | components['schemas']['FailureMessage'];
    Hello: {
      protocol: number;
      node: string;
    };
    HelloMessage: {
      hello: components['schemas']['Hello'];
    };
    ImageAnswer: {
      found: boolean | null;
    };
    ImageName: {
      image: string;
    };
    LimitsQuestion: {
      provider: string;
      image: string;
      hosts: string[];
      command: string[];
      input_lines: string[];
    };
    LineCount: {
      lines: number;
    };
    LineMessage: {
      id: number;
      line: components['schemas']['LinePiece'];
    };
    LinePiece: {
      index: number;
      text: string;
      is_last: boolean;
    };
    Load: {
      ceiling: components['schemas']['Ceiling'];
      readings: components['schemas']['LoadReading'][];
    };
    LoadReading: {
      container: string;
      session: string;
      cpu_micros: number;
      taken_micros: number;
      memory_bytes: number;
    };
    LogRequest: {
      container: string;
      after: number;
      follow: boolean;
      max_bytes: number | null;
    };
    Methods: {
      'executor.echo': {
        params: components['schemas']['Echo'];
        result: components['schemas']['LineCount'];
      };
      'container.workspace_problem': {
        params: components['schemas']['WorkspaceQuestion'];
        result: components['schemas']['WorkspaceAnswer'];
      };
      'container.create': {
        params: components['schemas']['ContainerOrder'];
        result: components['schemas']['ContainerId'];
      };
      'container.start': {
        params: components['schemas']['ContainerId'];
        result: components['schemas']['Nothing'];
      };
      'container.stop': {
        params: components['schemas']['ContainerId'];
        result: components['schemas']['Nothing'];
      };
      'container.remove': {
        params: components['schemas']['ContainerId'];
        result: components['schemas']['Nothing'];
      };
      'container.discard': {
        params: components['schemas']['ContainerId'];
        result: components['schemas']['Nothing'];
      };
      'container.list': {
        params: components['schemas']['Nothing'];
        result: components['schemas']['ContainerStates'];
      };
      'container.inspect': {
        params: components['schemas']['ContainerId'];
        result: components['schemas']['ContainerState'];
      };
      'container.read_lines': {
        params: components['schemas']['LogRequest'];
        result: components['schemas']['LineCount'];
      };
      'container.release_network': {
        params: components['schemas']['ContainerId'];
        result: components['schemas']['NetworkReport'];
      };
      'container.load': {
        params: components['schemas']['Nothing'];
        result: components['schemas']['Load'];
      };
      'network.remove_abandoned': {
        params: components['schemas']['Nothing'];
        result: components['schemas']['Nothing'];
      };
      'limits.ask': {
        params: components['schemas']['LimitsQuestion'];
        result: components['schemas']['LineCount'];
      };
      'node.check': {
        params: components['schemas']['Nothing'];
        result: components['schemas']['Availability'];
      };
      'node.has_image': {
        params: components['schemas']['ImageName'];
        result: components['schemas']['ImageAnswer'];
      };
      'node.check_free_space': {
        params: components['schemas']['Nothing'];
        result: components['schemas']['FreeSpace'];
      };
      'project.set_folder': {
        params: components['schemas']['ProjectFolder'];
        result: components['schemas']['Nothing'];
      };
      'folder.look': {
        params: components['schemas']['FolderPath'];
        result: components['schemas']['FolderAnswer'];
      };
      'git.list_worktrees': {
        params: components['schemas']['ProjectId'];
        result: components['schemas']['Worktrees'];
      };
      'git.worktree_statuses': {
        params: components['schemas']['ProjectId'];
        result: components['schemas']['WorktreeStates'];
      };
      'git.create_clone': {
        params: components['schemas']['CloneOrder'];
        result: components['schemas']['Nothing'];
      };
      'git.clone_commit': {
        params: components['schemas']['CommitCloneOrder'];
        result: components['schemas']['Nothing'];
      };
      'git.fetch_branch': {
        params: components['schemas']['BranchFetch'];
        result: components['schemas']['BranchFetched'];
      };
      'git.added_by_branch': {
        params: components['schemas']['WorkspaceBranch'];
        result: components['schemas']['BranchHead'];
      };
      'secrets.check': {
        params: components['schemas']['Nothing'];
        result: components['schemas']['Availability'];
      };
      'secrets.find_in_branch': {
        params: components['schemas']['SecretSearch'];
        result: components['schemas']['SecretReport'];
      };
      'git.remote_url': {
        params: components['schemas']['ProjectId'];
        result: components['schemas']['RemoteUrl'];
      };
      'git.manifest_names': {
        params: components['schemas']['ProjectId'];
        result: components['schemas']['FileNames'];
      };
      'git.push': {
        params: components['schemas']['BranchPushOrder'];
        result: components['schemas']['PushAnswer'];
      };
      'git.new_subjects': {
        params: components['schemas']['ProjectCommit'];
        result: components['schemas']['Subjects'];
      };
      'github.read_pull_request': {
        params: components['schemas']['PullRequestNumber'];
        result: components['schemas']['PullRequestChecks'];
      };
      'github.find_pull_request': {
        params: components['schemas']['PullRequestSearch'];
        result: components['schemas']['PullRequestFound'];
      };
      'github.open_pull_request': {
        params: components['schemas']['PullRequestOrder'];
        result: components['schemas']['PullRequestInfo'];
      };
      'github.close_pull_request': {
        params: components['schemas']['PullRequestNumber'];
        result: components['schemas']['PullRequestInfo'];
      };
      'workspace.look': {
        params: components['schemas']['WorkspaceId'];
        result: components['schemas']['WorkspaceFolder'];
      };
      'workspace.has_uncommitted_changes': {
        params: components['schemas']['WorkspaceId'];
        result: components['schemas']['ChangesAnswer'];
      };
      'workspace.remove': {
        params: components['schemas']['WorkspaceId'];
        result: components['schemas']['Nothing'];
      };
      'files.create_folders': {
        params: components['schemas']['SessionId'];
        result: components['schemas']['Nothing'];
      };
      'files.copy_artifacts': {
        params: components['schemas']['ArtifactCopy'];
        result: components['schemas']['Nothing'];
      };
      'files.read_artifact': {
        params: components['schemas']['FileRequest'];
        result: components['schemas']['FilePiece'];
      };
      'files.write_attachment': {
        params: components['schemas']['AttachmentPiece'];
        result: components['schemas']['Nothing'];
      };
      'files.remove_attachment': {
        params: components['schemas']['AttachmentName'];
        result: components['schemas']['Nothing'];
      };
      'files.delete_artifacts': {
        params: components['schemas']['SessionId'];
        result: components['schemas']['Nothing'];
      };
      'files.start_check': {
        params: components['schemas']['CheckId'];
        result: components['schemas']['Nothing'];
      };
      'files.create_check_artifacts': {
        params: components['schemas']['CheckId'];
        result: components['schemas']['Nothing'];
      };
      'files.delete_check': {
        params: components['schemas']['CheckId'];
        result: components['schemas']['Nothing'];
      };
    };
    NetworkReport: {
      blocked: components['schemas']['RefusedHosts'] | null;
    };
    Nothing: Record<string, never>;
    Place: {
      kind: 'session' | 'check';
      id: string;
    };
    ProjectCommit: {
      project: string;
      commit: string;
    };
    ProjectFolder: {
      project: string;
      folder: string;
      worktrees: string | null;
    };
    ProjectId: {
      project: string;
    };
    PullRequestChecks: {
      state: 'open' | 'closed' | 'merged';
      head: string;
      has_conflict: boolean | null;
      checks: components['schemas']['CheckInfo'][];
      all_listed: boolean;
      required: string[];
    };
    PullRequestFound: {
      pull_request: components['schemas']['PullRequestInfo'] | null;
    };
    PullRequestInfo: {
      number: number;
      url: string;
      state: 'open' | 'closed' | 'merged';
    };
    PullRequestNumber: {
      repository: components['schemas']['Repository'];
      number: number;
    };
    PullRequestOrder: {
      repository: components['schemas']['Repository'];
      branch: string;
      base: string;
      title: string;
      body: string;
    };
    PullRequestSearch: {
      repository: components['schemas']['Repository'];
      branch: string;
    };
    PushAnswer: {
      pushed: boolean;
    };
    RefusedHost: {
      host: string;
      count: number;
    };
    RefusedHosts: {
      hosts: components['schemas']['RefusedHost'][];
      more_hosts: number;
    };
    RemoteProblem: 'unreachable' | 'signed_out' | 'no_right' | 'refused' | 'branch_moved' | 'no_github' | 'local_git' | 'elsewhere';
    RemoteUrl: {
      url: string | null;
    };
    Repository: {
      owner: string;
      name: string;
    };
    RequestMessage: {
      id: number;
      method: string;
      params: {
        [key: string]: unknown;
      };
    };
    ResultMessage: {
      id: number;
      result: {
        [key: string]: unknown;
      };
    };
    SecretReport: {
      head: string;
      secrets: components['schemas']['FoundSecret'][];
    };
    SecretSearch: {
      project: string;
      workspace: components['schemas']['Place'];
      branch: string;
      limit: number;
    };
    SessionId: {
      session: string;
    };
    Subjects: {
      subjects: string[];
    };
    ToExecutor: components['schemas']['RequestMessage'] | components['schemas']['CancelMessage'];
    WorkspaceAnswer: {
      problem: string | null;
    };
    WorkspaceBranch: {
      project: string;
      workspace: components['schemas']['Place'];
      branch: string;
    };
    WorkspaceFolder: {
      exists: boolean;
      folder: string | null;
    };
    WorkspaceId: {
      workspace: components['schemas']['Place'];
    };
    WorkspaceQuestion: {
      provider: string;
      workspace: components['schemas']['Place'];
    };
    Worktree: {
      path: string;
      branch: string | null;
      head: string;
    };
    WorktreeState: {
      path: string;
      branch: string | null;
      head: string;
      is_dirty: boolean;
    };
    WorktreeStates: {
      worktrees: components['schemas']['WorktreeState'][];
    };
    Worktrees: {
      worktrees: components['schemas']['Worktree'][];
    };
  };
  responses: never;
  parameters: never;
  requestBodies: never;
  headers: never;
  pathItems: never;
}
