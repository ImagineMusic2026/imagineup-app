import { CalendarClock, CalendarX, type LucideIcon } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { IconTile } from '@/components/icon-tile';
import { Text } from '@/components/text';
import { t } from '@/i18n';
import { colors, spacing } from '@/theme';

import type { CalendarNotice } from '../calendar-notices';

type ChangedNotice = Extract<CalendarNotice, { kind: 'changed' }>;

export interface CalendarNoticesProps {
  notices: readonly CalendarNotice[];
  /** "Pôr na agenda": abre a tela do sistema com o show como está agora. */
  onUpdate: (notice: ChangedNotice) => void;
  /** "Entendi": esquece o show que saiu da agenda. */
  onDismiss: (eventId: string) => void;
  style?: StyleProp<ViewStyle>;
}

interface NoticeCardProps {
  icon: LucideIcon;
  show: string;
  message: string;
  action: ReactNode;
  testID: string;
}

/**
 * Um aviso: o nome do show e a frase são um foco só para o leitor de tela, e o
 * botão tem o dele, irmão do texto. O card não é pressável.
 */
function NoticeCard({ icon, show, message, action, testID }: NoticeCardProps) {
  return (
    <Card testID={testID}>
      <View style={styles.row}>
        <IconTile icon={icon} tone="events" />
        <View style={styles.body}>
          <View accessible accessibilityLabel={t('agenda.calendar.notice', { show, message })}>
            <Text variant="label">{show}</Text>
            <Text variant="bodySmall" color={colors.textSecondary} style={styles.message}>
              {message}
            </Text>
          </View>
          <View style={styles.action}>{action}</View>
        </View>
      </View>
    </Card>
  );
}

/**
 * Os avisos dos shows que o fã levou para a agenda do celular, no topo da
 * Agenda (1m, seção 45): a data mudou ("Pôr na agenda" abre a tela de novo,
 * com a data nova) ou o show saiu da agenda do app ("Entendi"). O evento na
 * agenda do celular é do fã: o app não o muda nem o apaga.
 */
export function CalendarNotices({ notices, onUpdate, onDismiss, style }: CalendarNoticesProps) {
  if (notices.length === 0) return null;
  return (
    <View style={[styles.list, style]}>
      {notices.map((notice) =>
        notice.kind === 'changed' ? (
          <NoticeCard
            key={notice.show.id}
            icon={CalendarClock}
            show={notice.show.title}
            message={t('agenda.calendar.changed')}
            testID={`calendar-notice-${notice.show.id}`}
            action={
              <Button
                label={t('agenda.calendar.add')}
                accessibilityLabel={t('agenda.calendar.label', { show: notice.show.title })}
                accessibilityHint={t('agenda.calendar.hint')}
                variant="eventsTinted"
                size="sm"
                onPress={() => onUpdate(notice)}
                testID={`calendar-notice-${notice.show.id}-add`}
              />
            }
          />
        ) : (
          <NoticeCard
            key={notice.eventId}
            icon={CalendarX}
            show={notice.title}
            message={t('agenda.calendar.removed')}
            testID={`calendar-notice-${notice.eventId}`}
            action={
              <Button
                label={t('agenda.calendar.dismiss')}
                accessibilityLabel={t('agenda.calendar.dismissLabel', { show: notice.title })}
                variant="outline"
                size="sm"
                onPress={() => onDismiss(notice.eventId)}
                testID={`calendar-notice-${notice.eventId}-dismiss`}
              />
            }
          />
        ),
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  list: {
    gap: spacing.listGap,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
  },
  body: {
    flex: 1,
  },
  message: {
    marginTop: spacing.metaGap,
  },
  // O botão desenha menos que o alvo de 44: a sobra de baixo entra no padding do card.
  action: {
    alignItems: 'flex-start',
    marginTop: spacing.xs,
    marginBottom: -spacing.sm,
  },
});
