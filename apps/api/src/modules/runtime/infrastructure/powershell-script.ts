export interface PowerShellInvocation {
  readonly args: readonly string[];
  readonly command: 'powershell';
  readonly input: string;
}

const PRELUDE = `[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$ErrorActionPreference = 'Stop'
$ImmersionInput = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String([Console]::In.ReadLine()))
`;

export class PowerShellScript {
  private readonly body: string;

  private constructor(body: string) {
    this.body = body;
  }

  static constant(template: TemplateStringsArray): PowerShellScript {
    return new PowerShellScript(template.join(''));
  }

  invocation(input: string): PowerShellInvocation {
    return {
      args: ['-NoProfile', '-STA', '-Command', `${PRELUDE}${this.body}`],
      command: 'powershell',
      input: `${Buffer.from(input, 'utf8').toString('base64')}\n`,
    };
  }
}
