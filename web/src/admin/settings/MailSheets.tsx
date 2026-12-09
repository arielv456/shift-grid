// The two sheets of "sending emails": connecting a Gmail account (the server logs in and sends a
// test email to the admin before it stores anything) and disconnecting it. Each closes once the screen's
// `mailSender` document shows the change.
import type { MailSender } from '@shift-grid/rules';
import { useState, type ReactNode } from 'react';
import { call, type Answer } from '../../api/call.ts';
import { ErrorLine } from '../../api/ErrorLine.tsx';
import { useAction } from '../../api/useAction.ts';
import { TextField } from '../../components/Field.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import type { Opening } from '../../components/useOpen.ts';
import { t } from '../../i18n/index.ts';
import { useOrg } from '../../org/OrgContext.ts';

type ConnectAnswer = Answer<object, 'NO_VERIFIED_EMAIL' | 'MAIL_LOGIN_FAILED' | 'MAIL_SEND_FAILED'>;

/** The screen's own words for the refusals a connection can meet. */
const CONNECT_TEXTS: Partial<Record<string, string>> = {
  MAIL_LOGIN_FAILED: t('settings.mail.error.login'),
  MAIL_SEND_FAILED: t('settings.mail.error.send'),
  NO_VERIFIED_EMAIL: t('settings.mail.error.noEmail'),
  RATE_LIMITED: t('settings.mail.error.tooMany'),
  INVALID_INPUT: t('settings.mail.error.invalid'),
};

type SheetProps = { opening: Opening; sender: MailSender | null; onSaved: () => void };

type Button = {
  label: string;
  onClick: () => void;
  disabled: boolean;
  busy: boolean;
  danger?: boolean;
};
type MailSheetProps = { opening: Opening; title: string; text: string; primary: Button };

function MailSheet({ opening, children, ...shown }: MailSheetProps & { children: ReactNode }) {
  return (
    <Sheet
      opened={opening.isOpen}
      onClose={opening.close}
      {...shown}
      secondary={{ label: t('action.back'), onClick: opening.close }}
    >
      {children}
    </Sheet>
  );
}

type Send = () => Promise<Answer<object, string>>;

const closing = (opening: Opening, onSaved: () => void, afterSave: () => void) => (): void => {
  afterSave();
  onSaved();
  opening.close();
};

/** The primary button of one sheet: runs the call, then closes once the screen shows the change. */
function useSheetButton({ opening, sender, onSaved }: SheetProps, afterSave: () => void) {
  const action = useAction([sender]);
  const done = closing(opening, onSaved, afterSave);
  const button = (label: string, send: Send, isReady = true): Button => ({
    label,
    onClick: () => {
      action.run(send, done);
    },
    disabled: !isReady || action.isBusy,
    busy: action.isBusy,
  });
  return { button, isBusy: action.isBusy, errorCode: action.errorCode };
}

function useConnect(props: SheetProps) {
  const { orgId } = useOrg();
  const [address, setAddress] = useState('');
  const [password, setPassword] = useState('');
  // The password stays in the page no longer than it is needed.
  const sheet = useSheetButton(props, () => {
    setPassword('');
  });
  const input = { address, appPassword: password };
  const send = () => call<ConnectAnswer>('connectOrgMail', input, { orgId });
  const label = t(sheet.isBusy ? 'settings.mail.checking' : 'settings.mail.save');
  const primary = sheet.button(label, send, address.trim() !== '' && password.trim() !== '');
  return { address, setAddress, password, setPassword, primary, errorCode: sheet.errorCode };
}

export function ConnectMailSheet(props: SheetProps): React.JSX.Element {
  const connect = useConnect(props);
  return (
    <MailSheet
      opening={props.opening}
      title={t('settings.mail.sheetTitle')}
      text={t('settings.mail.steps')}
      primary={connect.primary}
    >
      <AddressField value={connect.address} onChange={connect.setAddress} />
      <PasswordField value={connect.password} onChange={connect.setPassword} />
      <ErrorLine code={connect.errorCode} texts={CONNECT_TEXTS} />
    </MailSheet>
  );
}

type FieldProps = { value: string; onChange: (value: string) => void };

function AddressField({ value, onChange }: FieldProps): React.JSX.Element {
  return (
    <TextField
      label={t('settings.mail.address')}
      type="email"
      autoComplete="off"
      value={value}
      onChange={onChange}
    />
  );
}

function PasswordField({ value, onChange }: FieldProps): React.JSX.Element {
  return (
    <TextField
      label={t('settings.mail.password')}
      hint={t('settings.mail.passwordHint')}
      type="password"
      autoComplete="off"
      spellCheck={false}
      value={value}
      onChange={onChange}
    />
  );
}

export function DisconnectMailSheet(props: SheetProps): React.JSX.Element {
  const { orgId } = useOrg();
  const sheet = useSheetButton(props, () => undefined);
  const send = () => call<Answer>('disconnectOrgMail', { confirm: true }, { orgId });
  return (
    <MailSheet
      opening={props.opening}
      title={t('settings.mail.disconnectTitle')}
      text={t('settings.mail.disconnectText', { address: props.sender?.address ?? '' })}
      primary={{ ...sheet.button(t('settings.mail.disconnect'), send), danger: true }}
    >
      <ErrorLine code={sheet.errorCode} />
    </MailSheet>
  );
}
