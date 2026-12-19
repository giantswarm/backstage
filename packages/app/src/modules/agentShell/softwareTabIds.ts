/** The tabs of `/software/:tab`, in strip order; the first is the default. */
export const SOFTWARE_TAB_IDS = ['apps', 'catalog'] as const;

export type SoftwareTabId = (typeof SOFTWARE_TAB_IDS)[number];
