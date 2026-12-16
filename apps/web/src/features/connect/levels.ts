/** What a connected app may do: the person picks one on the Allow page. */
export const CONNECTOR_LEVELS = ['read', 'write', 'full'] as const;
export type ConnectorLevel = (typeof CONNECTOR_LEVELS)[number];
