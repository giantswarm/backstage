import { Text } from '@backstage/ui';
import CheckCircleIcon from '@material-ui/icons/CheckCircle';
import EditIcon from '@material-ui/icons/Edit';
import HelpOutlineIcon from '@material-ui/icons/HelpOutline';
import RadioButtonUncheckedIcon from '@material-ui/icons/RadioButtonUnchecked';
import RemoveCircleIcon from '@material-ui/icons/RemoveCircle';
import ScheduleIcon from '@material-ui/icons/Schedule';

import { PENDING_ACTION, type ObjectAction } from '../../lib/clusterManager';

type Marker = {
  Icon: typeof CheckCircleIcon;
  color: string;
  label: string;
};

/** How each action reads: its icon, its colour and its accessible label. */
const MARKERS: Record<string, Marker> = {
  'would-create': {
    Icon: CheckCircleIcon,
    color: 'var(--bui-fg-positive)',
    label: 'Would be created',
  },
  create: {
    Icon: CheckCircleIcon,
    color: 'var(--bui-fg-positive)',
    label: 'To be created',
  },
  created: {
    Icon: CheckCircleIcon,
    color: 'var(--bui-fg-positive)',
    label: 'Created',
  },
  'would-update': {
    Icon: EditIcon,
    color: 'var(--bui-fg-warning)',
    label: 'Would be updated',
  },
  update: {
    Icon: EditIcon,
    color: 'var(--bui-fg-warning)',
    label: 'To be updated',
  },
  updated: {
    Icon: EditIcon,
    color: 'var(--bui-fg-warning)',
    label: 'Updated',
  },
  'would-delete': {
    Icon: RemoveCircleIcon,
    color: 'var(--bui-fg-negative)',
    label: 'Would be deleted',
  },
  delete: {
    Icon: RemoveCircleIcon,
    color: 'var(--bui-fg-negative)',
    label: 'To be deleted',
  },
  deleted: {
    Icon: RemoveCircleIcon,
    color: 'var(--bui-fg-negative)',
    label: 'Deleted',
  },
  unchanged: {
    Icon: RadioButtonUncheckedIcon,
    color: 'var(--bui-fg-secondary)',
    label: 'Unchanged',
  },
  [PENDING_ACTION]: {
    Icon: ScheduleIcon,
    color: 'var(--bui-fg-secondary)',
    label: 'Not applied yet',
  },
};

/** An action cluster-manager names that the portal does not know: its own word. */
function markerOf(action: string): Marker {
  return (
    MARKERS[action] ?? {
      Icon: HelpOutlineIcon,
      color: 'var(--bui-fg-secondary)',
      label: action,
    }
  );
}

/**
 * The objects a write would touch, or touched, one per row: what happens to
 * it as an icon with its label for assistive technology (a green check for a
 * create, and for the actions in `checked`: the deletes of a removal, say),
 * then its kind and namespace/name.
 */
export function ObjectActionList({
  objects,
  checked = [],
}: {
  objects: ObjectAction[];
  /** Actions shown with the green check too, keeping their own label. */
  checked?: readonly string[];
}) {
  return (
    <ul
      aria-label="Objects"
      data-testid="object-actions"
      style={{
        listStyle: 'none',
        margin: 0,
        padding: 0,
        display: 'flex',
        flexDirection: 'column',
        gap: 'var(--bui-space-1)',
      }}
    >
      {objects.map(object => {
        const marker = markerOf(object.action);
        const { Icon, color, label } = checked.includes(object.action)
          ? { ...MARKERS.create, label: marker.label }
          : marker;
        return (
          <li
            key={`${object.kind}/${object.namespace}/${object.name}`}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 'var(--bui-space-2)',
            }}
          >
            <Icon
              titleAccess={label}
              fontSize="small"
              style={{ color, flexShrink: 0 }}
            />
            <Text variant="body-medium">
              {object.kind}{' '}
              <Text as="span" variant="body-medium" color="secondary">
                {object.namespace ? `${object.namespace}/` : ''}
                {object.name}
              </Text>
            </Text>
          </li>
        );
      })}
    </ul>
  );
}
