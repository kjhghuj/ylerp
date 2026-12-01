import React, { useId, useState } from 'react';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import type { translations } from '../../translations';

export interface NodeTemplateUpdateAction {
    label: string;
    onSave: (nodeId: string) => Promise<boolean>;
}

interface ProfitNodeTemplateActionsProps {
    nodeId: string;
    strings: typeof translations.zh.profit.matrix;
    saving?: boolean;
    canSave?: boolean;
    onSaveTemplate: (nodeId: string, name: string) => Promise<boolean> | void;
    update?: NodeTemplateUpdateAction;
}

export function ProfitNodeTemplateActions({ nodeId, strings, saving = false, canSave = true, onSaveTemplate, update }: ProfitNodeTemplateActionsProps) {
    const [templateName, setTemplateName] = useState('');
    const targetId = useId();
    const updateHint = update?.label ?? strings.updateTemplateUnavailable;

    return (
        <div data-profit-section="footer" aria-busy={saving}
            className="border-t border-border bg-muted/30 px-2.5 py-2 lg:py-1">
            <div className="flex items-center gap-1.5">
                <Input
                    placeholder={strings.templateName}
                    aria-label={strings.templateName}
                    value={templateName}
                    disabled={saving}
                    onChange={event => setTemplateName(event.target.value)}
                    className="min-w-0 flex-1 text-xs"
                />
                <Button size="sm" className="px-2" disabled={saving || !canSave || !templateName.trim()} onClick={async () => {
                    if (await onSaveTemplate(nodeId, templateName.trim()) !== false) setTemplateName('');
                }}>
                    {strings.saveTemplate}
                </Button>
                <Button variant="outline" size="sm" className="px-2" disabled={saving || !canSave || !update}
                    aria-describedby={targetId} title={updateHint} onClick={() => void update?.onSave(nodeId)}>
                    {strings.updateTemplate}
                </Button>
            </div>
            <div id={targetId} className="sr-only">
                {updateHint}
            </div>
        </div>
    );
}
