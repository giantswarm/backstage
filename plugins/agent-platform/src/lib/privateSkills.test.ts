import {
  agentSkillsSecretOf,
  privateSkillsNotesOf,
  privateSourcesOf,
  skillsCredentialOf,
} from './privateSkills';

const PRIVATE = new Set(['https://github.com/giantswarm/claude-code']);
const COMMIT = 'a'.repeat(40);

describe('privateSourcesOf', () => {
  it('names each private repository of the skills and plugins once, as written', () => {
    expect(
      privateSourcesOf(
        {
          skills: [
            {
              name: 'kyverno',
              git: {
                url: 'https://github.com/GiantSwarm/claude-code',
                commit: COMMIT,
              },
            },
            {
              name: 'review',
              git: {
                url: 'https://github.com/giantswarm/agent-skills',
                commit: COMMIT,
              },
            },
            { name: 'packaged', oci: 'gsoci.azurecr.io/skills/x@sha256:1' },
          ],
          plugins: [
            {
              git: {
                url: 'https://github.com/giantswarm/claude-code.git',
                commit: COMMIT,
              },
            },
          ],
        },
        PRIVATE,
      ),
    ).toEqual([{ name: 'GiantSwarm/claude-code', host: 'github.com' }]);
  });

  it('finds none among public sources', () => {
    expect(
      privateSourcesOf(
        {
          skills: [
            {
              name: 'review',
              git: {
                url: 'https://github.com/giantswarm/agent-skills',
                commit: COMMIT,
              },
            },
          ],
        },
        PRIVATE,
      ),
    ).toEqual([]);
  });
});

describe('skillsCredentialOf', () => {
  it('is the installation credential, with a failed refresh', () => {
    expect(
      skillsCredentialOf({
        skillsGitAuthSecretName: 'agent-manager-skills-token',
        skillsGitAuthMint: {
          secretName: 'agent-manager-skills-token',
          error: 'GitHub answered 401',
        },
      }),
    ).toEqual({
      kind: 'installation',
      secretName: 'agent-manager-skills-token',
      refreshError: 'GitHub answered 401',
    });
  });

  it('is none without an installation credential', () => {
    expect(skillsCredentialOf({})).toEqual({ kind: 'none' });
  });

  it("is the agent's own when it names another Secret", () => {
    expect(
      skillsCredentialOf({ skillsGitAuthSecretName: 'shared' }, 'team-token'),
    ).toEqual({ kind: 'agent', secretName: 'team-token' });
    expect(
      skillsCredentialOf({ skillsGitAuthSecretName: 'shared' }, 'shared'),
    ).toEqual({ kind: 'installation', secretName: 'shared' });
  });
});

describe('agentSkillsSecretOf', () => {
  it("reads the agent's own credential from its values", () => {
    expect(
      agentSkillsSecretOf({
        values: { skillsGitAuthSecretRef: { name: 'team-token' } },
      }),
    ).toBe('team-token');
    expect(agentSkillsSecretOf({ values: {} })).toBeUndefined();
    expect(agentSkillsSecretOf(undefined)).toBeUndefined();
  });

  it('reads the one of the host where the values name several', () => {
    const agent = {
      values: {
        skillsGitAuthSecretRefs: [
          { host: 'github.com', name: 'shared' },
          { host: 'gitlab.example.com:9443', name: 'gitlab-token' },
        ],
      },
    };
    expect(agentSkillsSecretOf(agent)).toBe('shared');
    expect(agentSkillsSecretOf(agent, 'gitlab.example.com:9443')).toBe(
      'gitlab-token',
    );
    expect(agentSkillsSecretOf(agent, 'gitlab.example.com')).toBeUndefined();
  });
});

describe('privateSkillsNotesOf', () => {
  const onGitHub = (name: string) => ({ name, host: 'github.com' });
  const base = {
    privateSources: [onGitHub('giantswarm/claude-code')],
    installation: 'gazelle',
  };

  it('says nothing without a private source', () => {
    expect(
      privateSkillsNotesOf({ ...base, privateSources: [], info: {} }),
    ).toEqual([]);
  });

  it('warns, and names the contract, when the installation has no credential', () => {
    const [note, ...others] = privateSkillsNotesOf({ ...base, info: {} });
    expect(others).toEqual([]);
    expect(note).toMatchObject({
      status: 'warning',
      title: 'No credential for private skills',
    });
    expect(note.description).toContain(
      'giantswarm/claude-code is a private repository',
    );
    expect(note.description).toContain('a Secret with the key token');
    expect(note.description).toContain('can be created');
  });

  it('warns when the minted token fails to refresh', () => {
    expect(
      privateSkillsNotesOf({
        ...base,
        info: {
          skillsGitAuthSecretName: 'skills-token',
          skillsGitAuthMint: {
            secretName: 'skills-token',
            error: 'GitHub answered 401',
          },
        },
      }),
    ).toMatchObject([
      {
        status: 'warning',
        description: expect.stringContaining('GitHub answered 401'),
      },
    ]);
  });

  it('names the credential the agent will use', () => {
    expect(
      privateSkillsNotesOf({
        ...base,
        privateSources: [onGitHub('giantswarm/a'), onGitHub('giantswarm/b')],
        info: { skillsGitAuthSecretName: 'skills-token' },
      }),
    ).toEqual([
      {
        status: 'info',
        title: 'Private skills',
        description:
          "giantswarm/a and giantswarm/b are private. The agent fetches them with the installation's credential Secret skills-token; there is nothing to set up.",
      },
    ]);
  });

  describe('on a host other than github.com', () => {
    const host = 'gitlab.example.com:9443';
    const privateSources = [
      onGitHub('giantswarm/a'),
      { name: `https://${host}/platform/ai/team/skills`, host },
    ];
    const info = { skillsGitAuthSecretName: 'skills-token' };

    it("never promises the installation's credential", () => {
      const notes = privateSkillsNotesOf({ ...base, privateSources, info });
      expect(notes).toMatchObject([
        { status: 'info', title: 'Private skills' },
        {
          status: 'warning',
          title: `The agent needs its own credential for ${host}`,
        },
      ]);
      expect(notes[0].description).not.toContain(host);
      expect(notes[1].description).not.toContain('skills-token');
    });

    describe('with a credential of the installation for it', () => {
      const secret = { host, namespace: 'kagent', secretName: 'gitlab-skills' };
      const noteWith = (
        state: 'ok' | 'unknown' | 'rejected',
        options: Partial<Parameters<typeof privateSkillsNotesOf>[0]> = {},
      ) =>
        privateSkillsNotesOf({
          ...base,
          privateSources: [privateSources[1]],
          namespace: 'kagent',
          info: {
            ...info,
            skillsGitHosts: [
              {
                ...secret,
                state,
                ...(state === 'rejected' && {
                  message: `${host} rejects the token of Secret gitlab-skills: it expired or was revoked.`,
                }),
              },
            ],
          },
          ...options,
        })[0];

      it.each(['ok', 'unknown'] as const)('names it while it is %s', state => {
        const note = noteWith(state);
        expect(note).toMatchObject({ status: 'info', title: 'Private skills' });
        expect(note.description).toContain(
          "the installation's credential Secret gitlab-skills",
        );
      });

      it('says what is wrong with a rejected token', () => {
        const note = noteWith('rejected');
        expect(note).toMatchObject({
          status: 'warning',
          title: `The credential for ${host} does not work`,
        });
        expect(note.description).toContain('it expired or was revoked');
      });

      it('does not promise it in another namespace', () => {
        for (const namespace of ['org-acme', undefined]) {
          expect(noteWith('ok', { namespace }).title).toBe(
            `The agent needs its own credential for ${host}`,
          );
        }
      });

      it('tells the agent’s own from it', () => {
        const agentWith = (name: string) => ({
          values: { skillsGitAuthSecretRefs: [{ host, name }] },
        });
        expect(
          noteWith('rejected', { agent: agentWith('own') }).description,
        ).toContain('its own credential Secret own');
        expect(
          noteWith('rejected', { agent: agentWith('gitlab-skills') }).status,
        ).toBe('warning');
      });
    });

    it("names the edited agent's own credential for it", () => {
      const [, note] = privateSkillsNotesOf({
        ...base,
        privateSources,
        info,
        agent: {
          values: {
            skillsGitAuthSecretRefs: [
              { host: 'github.com', name: 'skills-token' },
              { host, name: 'gitlab-token' },
            ],
          },
        },
      });
      expect(note).toMatchObject({ status: 'info' });
      expect(note.description).toContain(
        'its own credential Secret gitlab-token',
      );
    });
  });
});
