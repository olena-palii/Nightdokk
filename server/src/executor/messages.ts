export const MAX_LINE_BYTES = 8388608;

export interface components {
  schemas: {
    AddedText: {
      where: string;
      text: string;
      path: string | null;
    };
    AnswerOrder: {
      repository: components['schemas']['Repository'];
      number: number;
      comment: string;
      thread: string | null;
      url: string;
      text: string | null;
    };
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
      is_last: boolean;
    };
    Availability: {
      available: boolean;
    };
    BaseAnswer: {
      made: boolean;
    };
    BaseOrder: {
      project: string;
      base: string;
      known: string;
      session: string;
      name: string;
    };
    BranchFetch: {
      project: components['schemas']['ProjectPlace'];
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
      project: components['schemas']['ProjectPlace'];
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
    CheckLogRequest: {
      repository: components['schemas']['Repository'];
      url: string;
    };
    CloneOrder: {
      project: components['schemas']['ProjectPlace'];
      worktree: string | null;
      branch: string;
      workspace: components['schemas']['Place'];
    };
    CodeCommit: {
      commit: string;
    };
    CodeFolder: {
      folder: string;
    };
    CodeRemote: {
      found: boolean;
    };
    CodeVersion: {
      commit: string;
      changed: boolean;
    };
    CommitCloneOrder: {
      project: components['schemas']['ProjectPlace'];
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
    Conversation: {
      url: string;
      said: components['schemas']['Said'][];
      thread: string | null;
      resolved: boolean;
      place: string | null;
    };
    CopyOrder: {
      project: string;
      url: string;
      base: string;
    };
    Echo: {
      lines: string[];
      repeat: number;
    };
    ErrorKind:
      | 'node_timeout'
      | 'node_unavailable'
      | 'no_such_container'
      | 'no_such_artifact'
      | 'branch_moved'
      | 'vcs'
      | 'remote'
      | 'disk_full'
      | 'invalid_request'
      | 'not_supported'
      | 'not_ready'
      | 'failed';
    ExpectedFile: {
      path: string;
      git_id: string | null;
    };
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
    FilesAnswer: {
      same: boolean;
    };
    FilesQuestion: {
      folder: string;
      commit: string;
      files: components['schemas']['ExpectedFile'][];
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
    FoundSecrets: {
      secrets: components['schemas']['FoundSecret'][];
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
    ImageAge: {
      old: boolean;
    };
    ImageAnswer: {
      found: boolean | null;
    };
    ImageName: {
      image: string;
    };
    ImageWithLabel: {
      image: string;
      label: string;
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
    MainAnswer: {
      ahead: number;
      behind: number;
      missing: components['schemas']['TitledCommit'][];
      changed_files: string[];
    };
    MainQuestion: {
      folder: string;
      commit: string;
      latest: string;
      limit: number;
    };
    MergeAnswer: {
      commit: string;
    };
    MergeOrder: {
      repository: components['schemas']['Repository'];
      number: number;
      commit: string;
      title: string;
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
      'container.ceiling': {
        params: components['schemas']['Nothing'];
        result: components['schemas']['Ceiling'];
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
      'node.image_is_old': {
        params: components['schemas']['ImageWithLabel'];
        result: components['schemas']['ImageAge'];
      };
      'node.check_free_space': {
        params: components['schemas']['Nothing'];
        result: components['schemas']['FreeSpace'];
      };
      'node.read_sign_in_mark': {
        params: components['schemas']['ProviderName'];
        result: components['schemas']['SignInMark'];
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
        line: components['schemas']['AddedText'];
      };
      'secrets.check': {
        params: components['schemas']['Nothing'];
        result: components['schemas']['Availability'];
      };
      'secrets.find_in_branch': {
        params: components['schemas']['SecretSearch'];
        result: components['schemas']['SecretReport'];
      };
      'secrets.find_in_texts': {
        params: components['schemas']['TextSearch'];
        result: components['schemas']['FoundSecrets'];
      };
      'git.remote_url': {
        params: components['schemas']['ProjectQuestion'];
        result: components['schemas']['RemoteUrl'];
      };
      'git.manifest_names': {
        params: components['schemas']['ProjectQuestion'];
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
      'git.has_work': {
        params: components['schemas']['WorkQuestion'];
        result: components['schemas']['WorkAnswer'];
      };
      'git.refresh_copy': {
        params: components['schemas']['CopyOrder'];
        result: components['schemas']['Nothing'];
      };
      'git.write_newest_base': {
        params: components['schemas']['BaseOrder'];
        result: components['schemas']['BaseAnswer'];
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
      'github.reopen_pull_request': {
        params: components['schemas']['PullRequestNumber'];
        result: components['schemas']['PullRequestInfo'];
      };
      'github.merge_pull_request': {
        params: components['schemas']['MergeOrder'];
        result: components['schemas']['MergeAnswer'];
      };
      'github.rerun_checks': {
        params: components['schemas']['RerunOrder'];
        result: components['schemas']['RerunAnswer'];
      };
      'github.read_check_log': {
        params: components['schemas']['CheckLogRequest'];
        result: components['schemas']['LineCount'];
      };
      'github.read_comments': {
        params: components['schemas']['PullRequestNumber'];
        result: components['schemas']['LineCount'];
        line: components['schemas']['Conversation'];
      };
      'github.answer_comment': {
        params: components['schemas']['AnswerOrder'];
        result: components['schemas']['Nothing'];
      };
      'github.set_resolved': {
        params: components['schemas']['ThreadOrder'];
        result: components['schemas']['Nothing'];
      };
      'code.commit': {
        params: components['schemas']['CodeFolder'];
        result: components['schemas']['CodeCommit'];
      };
      'code.read_version': {
        params: components['schemas']['CodeFolder'];
        result: components['schemas']['CodeVersion'];
      };
      'code.has_remote': {
        params: components['schemas']['CodeFolder'];
        result: components['schemas']['CodeRemote'];
      };
      'code.fetch_main': {
        params: components['schemas']['CodeFolder'];
        result: components['schemas']['CodeCommit'];
      };
      'code.compare_with_main': {
        params: components['schemas']['MainQuestion'];
        result: components['schemas']['MainAnswer'];
      };
      'code.has_files': {
        params: components['schemas']['FilesQuestion'];
        result: components['schemas']['FilesAnswer'];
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
    PauseMessage: {
      pause: number;
    };
    Place: {
      kind: 'session' | 'check';
      id: string;
    };
    ProjectCommit: {
      project: components['schemas']['ProjectPlace'];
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
    ProjectPlace: {
      id: string;
      folder: 'owner' | 'copy';
    };
    ProjectQuestion: {
      project: components['schemas']['ProjectPlace'];
    };
    ProviderName: {
      provider: string;
    };
    PullRequestChecks: {
      state: 'open' | 'closed' | 'merged';
      head: string;
      has_conflict: boolean | null;
      checks: components['schemas']['CheckInfo'][];
      all_listed: boolean;
      required: string[];
      title: string;
      merged_as: string | null;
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
    RerunAnswer: {
      started: boolean;
    };
    RerunOrder: {
      repository: components['schemas']['Repository'];
      commit: string;
    };
    ResultMessage: {
      id: number;
      result: {
        [key: string]: unknown;
      };
    };
    ResumeMessage: {
      resume: number;
    };
    Said: {
      id: string;
      author: string;
      body: string;
      at: string;
      may_change: boolean;
      by_this_account: boolean;
      is_draft: boolean;
    };
    SecretReport: {
      head: string;
      secrets: components['schemas']['FoundSecret'][];
    };
    SecretSearch: {
      project: components['schemas']['ProjectPlace'];
      workspace: components['schemas']['Place'];
      branch: string;
      limit: number;
    };
    SessionId: {
      session: string;
    };
    SignInMark: {
      mark: string | null;
    };
    Subjects: {
      subjects: string[];
    };
    TextSearch: {
      texts: components['schemas']['AddedText'][];
    };
    ThreadOrder: {
      thread: string;
      resolved: boolean;
    };
    TitledCommit: {
      commit: string;
      title: string;
    };
    ToExecutor:
      | components['schemas']['RequestMessage']
      | components['schemas']['CancelMessage']
      | components['schemas']['PauseMessage']
      | components['schemas']['ResumeMessage'];
    WorkAnswer: {
      has_work: boolean;
    };
    WorkQuestion: {
      project: components['schemas']['ProjectPlace'];
      commit: string;
      base: string;
    };
    WorkspaceAnswer: {
      problem: string | null;
    };
    WorkspaceBranch: {
      project: components['schemas']['ProjectPlace'];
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
