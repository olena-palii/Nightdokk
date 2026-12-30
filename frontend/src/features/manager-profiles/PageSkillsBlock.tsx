import { DefinitionLink } from '@/features/definition-link/DefinitionLink';
import { SkillField } from '@/features/manager-settings/SettingField';
import { Panel, Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow, TableScroll } from '@/ui';
import { Block, type BlockProps } from './ProfileBlock';

export function PageSkillsBlock({ profile, update }: BlockProps) {
  return (
    <Block title="Skills by page" note="Added when you talk to the manager on that page.">
      <Panel className="overflow-hidden">
        <TableScroll label="Table of skills by page">
          <Table className="min-w-[36rem]">
            <TableHead>
              <TableHeaderCell>Page</TableHeaderCell>
              <TableHeaderCell>Skill</TableHeaderCell>
              <TableHeaderCell>What it helps with</TableHeaderCell>
            </TableHead>
            <TableBody>
              {profile.pageSkills.map(({ page, skill, help }) => (
                <TableRow key={page} hoverable={false}>
                  <TableCell>{page}</TableCell>
                  <TableCell>
                    <span className="inline-flex flex-wrap items-center gap-2">
                      <SkillField
                        label={`Skill for ${page}`}
                        value={skill}
                        onChange={(next) =>
                          update({ pageSkills: profile.pageSkills.map((item) => (item.page === page ? { ...item, skill: next } : item)) })
                        }
                      />
                      {skill ? <DefinitionLink name={skill} label="View" aria-label={`View skill: ${skill}`} /> : null}
                    </span>
                  </TableCell>
                  <TableCell>{help}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableScroll>
      </Panel>
    </Block>
  );
}
