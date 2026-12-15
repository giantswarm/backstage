import {
  Navigate,
  Route,
  Routes,
  useLocation,
  useParams,
} from 'react-router-dom';
import { useSplatBasePath } from '@giantswarm/backstage-plugin-ui-react';
import { AgentPlatformCookieAuth } from '../AgentPlatformCookieAuth';
import { AgentsDataProvider } from '../AgentsDataProvider';
import { ModelConfigsProvider } from '../ModelConfigsProvider';
import { QueryClientProvider } from '../QueryClientProvider';
import { AddSkillPage } from '../AddSkillPage';
import { EditSkillPage } from '../EditSkillPage';
import { SkillDetailPage } from '../SkillDetailPage';
import { ShellCustomizeRedirect } from '../ShellCustomizeRedirect';
import { useSkillCatalog } from '../../hooks/useSkillCatalog';
import {
  parseSkillDetailPath,
  SKILL_EDIT_SEGMENT,
  skillEditSplat,
} from '../../lib/skills';

/**
 * A skill's address below the list: its edit form at `<detail path>/edit`
 * (`skillEditSplat`, which leaves a skill directory named `edit` its own
 * page), else its detail page.
 */
function SkillRoute() {
  const splat = useParams()['*'] ?? '';
  const catalog = useSkillCatalog();
  const edited = skillEditSplat(splat, catalog.skills);
  return edited === undefined ? (
    <SkillDetailPage />
  ) : (
    <EditSkillPage splat={edited} />
  );
}

/**
 * The edit form's former address, `edit/<detail path>`, sent to
 * `<detail path>/edit` with its query, until the end of June 2027. The splat is
 * taken from the address as written, so its encoding stays. One that names
 * no repository goes to the list, as the edit form sent it.
 */
function FormerSkillEditRedirect() {
  const splat = useParams()['*'] ?? '';
  const { pathname, search, hash } = useLocation();
  // `<skills>/edit`, as written.
  const editBase = useSplatBasePath();
  if (!parseSkillDetailPath(splat)) {
    return <ShellCustomizeRedirect tab="skills" keepSearch={false} />;
  }
  const skills = editBase.slice(0, editBase.lastIndexOf('/'));
  const detailPath = pathname.slice(editBase.length).replace(/^\/+|\/+$/g, '');
  return (
    <Navigate
      to={{
        pathname: `${skills}/${detailPath}/${SKILL_EDIT_SEGMENT}`,
        search,
        hash,
      }}
      replace
    />
  );
}

/**
 * The skill pages under the Customize screen's Skills tab
 * (`/customize/skills`, whose bare path is the list): `new` is the add-skill
 * form, and everything else one skill's pages, addressed as
 * `<owner>/<repo>[/<skill dir>]` — a splat, because a skill directory may be
 * nested — with a tab (`instructions`, `used-by`) or the edit form (`edit`)
 * as one more segment.
 *
 * The provider stack mirrors `ConnectorUsedBy`'s: the detail page lists the
 * agents using the skill (`useAgents` under `AgentsDataProvider`, which reads
 * models through `ModelConfigsProvider`) and renders their avatars through the
 * cookie-authenticated backend. The header-actions slot is the Customize
 * page's, as for every tab under it.
 */
export function SkillsRouter() {
  return (
    <QueryClientProvider>
      <AgentPlatformCookieAuth>
        <ModelConfigsProvider>
          <AgentsDataProvider>
            <Routes>
              {/* Static `new` outranks the detail splat, so the add form
                    can never be swallowed by a skill's page. */}
              <Route path="new" element={<AddSkillPage />} />
              {/* The edit form's former address. It shadows the skills of
                    an account named `edit`, as it did while it was the
                    form's. */}
              <Route path="edit/*" element={<FormerSkillEditRedirect />} />
              <Route path="*" element={<SkillRoute />} />
            </Routes>
          </AgentsDataProvider>
        </ModelConfigsProvider>
      </AgentPlatformCookieAuth>
    </QueryClientProvider>
  );
}
