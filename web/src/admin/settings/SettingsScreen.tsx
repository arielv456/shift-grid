// Org settings, for admins (design: A05-Settings): a section menu — chips on a phone, an inner
// menu on a desktop — and one section at a time. The section is in the address, so a link can open it.
import {
  parseCategory,
  parseHoliday,
  parsePost,
  parseQualification,
  parseShiftType,
} from '@shift-grid/rules';
import { useSearchParams } from 'react-router';
import { Toast } from '../../components/Card.tsx';
import { useToast } from '../../components/useToast.ts';
import { readyParts, useCollection } from '../../data/useFirestore.ts';
import { t, type MessageKey } from '../../i18n/index.ts';
import { useOrg } from '../../org/OrgContext.ts';
import { OrgScreen } from '../../org/OrgScreen.tsx';
import styles from '../../org/org.module.css';
import { CategoriesSection } from './CategoriesSection.tsx';
import { PostsSection } from './PostsSection.tsx';
import { GeneralSection } from './GeneralSection.tsx';
import { HolidaysSection } from './HolidaysSection.tsx';
import { MailSection } from './MailSection.tsx';
import { RulesSection } from './RulesSection.tsx';
import { ShiftTypesSection } from './ShiftTypesSection.tsx';
import { SwapsSection } from './SwapsSection.tsx';

const SECTIONS = [
  'general',
  'categories',
  'posts',
  'shiftTypes',
  'holidays',
  'swaps',
  'mail',
  'rules',
] as const;
type Section = (typeof SECTIONS)[number];
const LABELS: Record<Section, MessageKey> = {
  general: 'settings.section.general',
  categories: 'settings.section.categories',
  posts: 'settings.section.posts',
  shiftTypes: 'settings.section.shiftTypes',
  holidays: 'settings.section.holidays',
  swaps: 'settings.section.swaps',
  mail: 'settings.section.mail',
  rules: 'settings.section.rules',
};
const isSection = (value: string | null): value is Section =>
  SECTIONS.some((section) => section === value);

function useSection() {
  const [params, setParams] = useSearchParams();
  const requested = params.get('section');
  const section: Section = isSection(requested) ? requested : 'general';
  const open = (item: Section) => (): void => {
    setParams(item === 'general' ? {} : { section: item }, { replace: true });
  };
  return { section, open };
}

type Sections = ReturnType<typeof useSection>;

function useSettingsData() {
  const { orgId } = useOrg();
  return readyParts({
    categories: useCollection(`orgs/${orgId}/categories`, parseCategory),
    qualifications: useCollection(`orgs/${orgId}/qualifications`, parseQualification),
    posts: useCollection(`orgs/${orgId}/posts`, parsePost),
    shiftTypes: useCollection(`orgs/${orgId}/shiftTypes`, parseShiftType),
    holidays: useCollection(`orgs/${orgId}/holidays`, parseHoliday),
  });
}

type SettingsData = Exclude<ReturnType<typeof useSettingsData>, 'loading' | 'error'>;
type BodyProps = SettingsData & { onSaved: () => void };

const BODIES: Record<Section, (props: BodyProps) => React.JSX.Element> = {
  general: GeneralSection,
  categories: CategoriesSection,
  posts: PostsSection,
  shiftTypes: ShiftTypesSection,
  holidays: HolidaysSection,
  swaps: SwapsSection,
  mail: MailSection,
  rules: RulesSection,
};

function SectionButton({ item, sections }: { item: Section; sections: Sections }) {
  const isOpen = item === sections.section;
  return (
    <button
      type="button"
      className={styles.sectionButton}
      aria-current={isOpen ? 'true' : undefined}
      onClick={sections.open(item)}
    >
      {t(LABELS[item])}
    </button>
  );
}

function SectionNav({ sections }: { sections: Sections }) {
  return (
    <nav aria-label={t('nav.settings')} className={styles.sectionNav}>
      {SECTIONS.map((item) => (
        <SectionButton key={item} item={item} sections={sections} />
      ))}
    </nav>
  );
}

function SettingsBody({ data, onSaved }: { data: SettingsData; onSaved: () => void }) {
  const sections = useSection();
  const Body = BODIES[sections.section];
  return (
    <div className={styles.settings}>
      <SectionNav sections={sections} />
      <div className={styles.sectionBody}>
        <Body {...data} onSaved={onSaved} />
      </div>
    </div>
  );
}

function useSavedToast() {
  const [toast, setToast] = useToast();
  const saved = (): void => {
    setToast(t('state.saved'));
  };
  return { toast: toast && <Toast>{toast}</Toast>, saved };
}

export function SettingsScreen(): React.JSX.Element {
  const data = useSettingsData();
  const { toast, saved } = useSavedToast();
  return (
    <OrgScreen
      title={t('nav.settings')}
      isAdminScreen
      status={typeof data === 'string' ? data : 'ready'}
      toast={toast}
    >
      {typeof data !== 'string' && <SettingsBody data={data} onSaved={saved} />}
    </OrgScreen>
  );
}
