import { Check, SlidersHorizontal } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { AIModelInfo, ResponseMode, UserSettings } from '../../shared/types.ts';
import { ModelCombobox } from '../components/ModelCombobox.tsx';
import { saveSettings } from '../lib/api.ts';

interface SettingsPageProps {
  models: AIModelInfo[];
  settings: UserSettings;
  onSettingsChange: (next: UserSettings) => void;
}

export function SettingsPage({
  models,
  settings,
  onSettingsChange,
}: SettingsPageProps) {
  const [draft, setDraft] = useState<UserSettings>(settings);
  const [saving, setSaving] = useState(false);
  const [savedFlag, setSavedFlag] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    setSavedFlag(false);
    try {
      const updated = await saveSettings(draft);
      onSettingsChange(updated);
      setSavedFlag(true);
      setTimeout(() => setSavedFlag(false), 2500);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to save settings.',
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-4 py-8 sm:px-6 lg:px-8 space-y-6">
      <div className="flex items-start gap-3">
        <div className="p-2 rounded-xl bg-violet-50 text-violet-600 mt-0.5">
          <SlidersHorizontal className="w-6 h-6" aria-hidden="true" />
        </div>
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900">
            Settings
          </h1>
          <p className="text-sm text-slate-600">
            Configure your AI command center preferences.
          </p>
        </div>
      </div>

      <form
        onSubmit={(e) => void handleSave(e)}
        className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs space-y-6"
      >
        <div className="space-y-1">
          <h2 className="text-lg font-semibold text-slate-900">
            Default Behavior
          </h2>
          <p className="text-sm text-slate-500">
            Set defaults for new conversations.
          </p>
        </div>

        <div className="space-y-5">
          <div className="space-y-2">
            <label className="block text-sm font-medium text-slate-800">
              Default Model
            </label>
            <ModelCombobox
              models={models}
              selectedModelId={draft.defaultModelId}
              onSelect={(id) =>
                setDraft((prev) => ({ ...prev, defaultModelId: id }))
              }
              label="Default Model"
            />
          </div>

          <div className="space-y-2">
            <label
              htmlFor="default-response-mode"
              className="block text-sm font-medium text-slate-800"
            >
              Default Response Mode
            </label>
            <select
              id="default-response-mode"
              value={draft.defaultResponseMode}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  defaultResponseMode: e.target.value as ResponseMode,
                }))
              }
              className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-violet-500"
            >
              <option value="Fast">Fast</option>
              <option value="Thinking">Thinking</option>
              <option value="Reasoning">Reasoning</option>
            </select>
            <p className="text-xs text-slate-500">
              Some models may not support all response modes.
            </p>
          </div>

          <div className="space-y-2">
            <label
              htmlFor="default-system-prompt"
              className="block text-sm font-medium text-slate-800"
            >
              Default System Prompt
            </label>
            <textarea
              id="default-system-prompt"
              rows={4}
              value={draft.defaultSystemPrompt}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  defaultSystemPrompt: e.target.value,
                }))
              }
              placeholder="You are a helpful assistant..."
              className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-violet-500"
            />
          </div>
        </div>

        {errorMsg && (
          <div className="px-3.5 py-2.5 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg">
            {errorMsg}
          </div>
        )}

        <div className="flex items-center justify-between pt-2 border-t border-slate-100">
          <div className="text-xs text-emerald-700 font-medium flex items-center gap-1.5">
            {savedFlag && (
              <>
                <Check className="w-4 h-4" aria-hidden="true" />
                <span>Preferences saved to your account.</span>
              </>
            )}
          </div>
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2.5 text-sm font-semibold text-white bg-violet-600 rounded-lg hover:bg-violet-700 disabled:opacity-60 transition-colors"
          >
            {saving ? 'Saving...' : 'Save Preferences'}
          </button>
        </div>
      </form>
    </div>
  );
}
