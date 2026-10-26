import { type OrganizationSummaryDto } from '@pravah/organizations';
import { CheckIcon, EmptyState, ListItem, Spinner, Text, useTheme } from '@pravah/ui-native';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

export interface OrgSwitcherProps {
  readonly organizations: readonly OrganizationSummaryDto[];
  readonly activeOrganizationId: string | null;
  readonly status: 'pending' | 'error' | 'success';
  readonly onSelect: (organizationId: string) => void;
}

/** The organization switcher of business mode: one row per membership, the active one checked. */
export function OrgSwitcher({
  organizations,
  activeOrganizationId,
  status,
  onSelect,
}: OrgSwitcherProps) {
  const { t } = useTranslation();
  const { theme } = useTheme();
  if (status === 'pending' && organizations.length === 0) {
    return <Spinner accessibilityLabel={t('common.loading')} />;
  }
  if (organizations.length === 0) {
    return (
      <EmptyState
        fill={false}
        title={
          status === 'error' ? t('organizations.loadFailed') : t('organizations.switcherEmpty')
        }
      />
    );
  }
  return (
    <View accessibilityRole="list" testID="org-switcher">
      {organizations.map((organization, index) => {
        const active = organization.organizationId === activeOrganizationId;
        return (
          <ListItem
            key={organization.organizationId}
            title={organization.displayName}
            subtitle={t('organizations.role', { role: organization.roleKey })}
            selected={active}
            accessibilityState={{ selected: active }}
            divider={index < organizations.length - 1}
            trailing={active ? <CheckIcon color={theme.colors.primary} size={18} /> : null}
            onPress={() => {
              onSelect(organization.organizationId);
            }}
          />
        );
      })}
      {status === 'error' ? (
        <Text variant="caption" tone="muted">
          {t('organizations.loadFailed')}
        </Text>
      ) : null}
    </View>
  );
}
