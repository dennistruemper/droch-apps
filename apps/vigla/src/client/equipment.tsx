import { createMemo, createSignal, For, Show, useContext } from "solid-js";
import {
  equipmentKinds,
  equipmentLabels,
  filterExercises,
  limits,
  todayEquipment,
  weightedEquipmentKinds,
  type EquipmentItem,
  type EquipmentKind,
} from "../domain/index.ts";
import { ViglaContext } from "./context.ts";
import { Sheet, useSheetChanges } from "./chrome.tsx";
import {
  equipmentItemEvents,
  equipmentPresetEvents,
  todayEquipmentEvents,
} from "./equipment-events.ts";
import { createSaveAction } from "./save-action.ts";
import { formatValue } from "./format.ts";

/** "Kettlebell · 10 kg". */
export function itemText(item: EquipmentItem) {
  return item.loadKg === null ? item.name : `${item.name} · ${formatValue(item.loadKg)} kg`;
}

/** Name suggestions for presets; nothing is created until the user saves one. */
const presetSuggestions = ["Gym", "Forest", "Home", "Park"];

/** Add, change or remove one of the user's equipment items. */
export function EquipmentSheet(props: { equipmentId: string | null; onClose: () => void }) {
  const vigla = useContext(ViglaContext);

  return (
    <Sheet
      open={props.equipmentId !== null}
      title={
        props.equipmentId && vigla.projection().equipment.has(props.equipmentId)
          ? "Equipment"
          : "Add equipment"
      }
      onClose={props.onClose}
    >
      <Show when={props.equipmentId} keyed>
        {(equipmentId) => <EquipmentForm equipmentId={equipmentId} onClose={props.onClose} />}
      </Show>
    </Sheet>
  );
}

function EquipmentForm(props: { equipmentId: string; onClose: () => void }) {
  const vigla = useContext(ViglaContext);
  const existing = () => vigla.projection().equipment.get(props.equipmentId);
  // Primitive seeds keep drafts stable while unrelated events re-project the log.
  const savedKind = createMemo((): EquipmentKind | "" => existing()?.kind ?? "");
  const savedName = createMemo(() => existing()?.name ?? "");
  const savedLoad = createMemo(() => (existing()?.loadKg ? String(existing()!.loadKg) : ""));
  const [kind, setKind] = createSignal(() => savedKind());
  const [name, setName] = createSignal(() => savedName());
  const [load, setLoad] = createSignal(() => savedLoad());
  const [confirm, setConfirm] = createSignal(false);

  useSheetChanges(
    () => kind() !== savedKind() || name().trim() !== savedName() || load().trim() !== savedLoad(),
  );

  const weighted = () => {
    const current = kind();

    return current !== "" && weightedEquipmentKinds.includes(current);
  };

  const action = createSaveAction<"save" | "remove">({
    append: (drafts) => vigla.append(drafts),
    toast: vigla.toast,
    onDone: (done) => {
      vigla.toast(done === "remove" ? "Equipment removed" : "Equipment saved");
      props.onClose();
    },
  });

  function save() {
    action.submit("save", () =>
      equipmentItemEvents(vigla.projection(), {
        equipmentId: props.equipmentId,
        kind: kind(),
        name: name(),
        loadKg: load(),
      }),
    );
  }

  function remove() {
    action.submit("remove", () => ({
      ok: true,
      value: [{ type: "equipment.removed", payload: { equipmentId: props.equipmentId } }],
    }));
  }

  return (
    <>
      <Show when={!existing()} fallback={<p class="note">{equipmentLabels[existing()!.kind]}</p>}>
        <label>
          Kind
          <select
            value={kind()}
            onChange={(event) => {
              const value = equipmentKinds.find((entry) => entry === event.currentTarget.value);
              // A new item is named after its kind until the user types a name.
              const previous = kind();

              if (!name().trim() || (previous && name() === equipmentLabels[previous]))
                setName(value ? equipmentLabels[value] : "");
              setKind(value ?? "");
            }}
          >
            <option value="">Choose…</option>
            <For each={equipmentKinds}>
              {(entry) => <option value={entry}>{equipmentLabels[entry]}</option>}
            </For>
          </select>
        </label>
      </Show>
      <label>
        Name
        <input
          maxlength={limits.name}
          value={name()}
          onInput={(event) => setName(event.currentTarget.value)}
        />
      </label>
      <Show when={weighted()}>
        <label>
          Weight, kg (optional)
          <input
            inputmode="decimal"
            value={load()}
            onInput={(event) => setLoad(event.currentTarget.value)}
          />
        </label>
      </Show>
      <Show when={action.error()}>
        <p role="alert">{action.error()}</p>
      </Show>
      <button type="button" disabled={action.busy()} onClick={save}>
        Save
      </button>
      <Show when={existing()}>
        <Show
          when={confirm()}
          fallback={
            <button type="button" class="ghost" onClick={() => setConfirm(true)}>
              Remove equipment…
            </button>
          }
        >
          <div class="stack">
            <p>Remove this item? It also leaves your presets and today's selection.</p>
            <div class="row">
              <button type="button" class="grow" disabled={action.busy()} onClick={remove}>
                Remove
              </button>
              <button type="button" class="ghost grow" onClick={() => setConfirm(false)}>
                Keep
              </button>
            </div>
          </div>
        </Show>
      </Show>
    </>
  );
}

/** Define, change or delete a named set of equipment such as "Gym". */
export function EquipmentPresetSheet(props: { presetId: string | null; onClose: () => void }) {
  const vigla = useContext(ViglaContext);

  return (
    <Sheet
      open={props.presetId !== null}
      title={
        props.presetId && vigla.projection().equipmentPresets.has(props.presetId)
          ? "Equipment preset"
          : "Add equipment preset"
      }
      onClose={props.onClose}
    >
      <Show when={props.presetId} keyed>
        {(presetId) => <PresetForm presetId={presetId} onClose={props.onClose} />}
      </Show>
    </Sheet>
  );
}

function PresetForm(props: { presetId: string; onClose: () => void }) {
  const vigla = useContext(ViglaContext);
  const existing = () => vigla.projection().equipmentPresets.get(props.presetId);
  const savedName = createMemo(() => existing()?.name ?? "");
  const savedIds = createMemo(() => (existing()?.equipmentIds ?? []).join("\n"));
  const [name, setName] = createSignal(() => savedName());

  const [selected, setSelected] = createSignal<readonly string[]>(() =>
    savedIds() ? savedIds().split("\n") : [],
  );

  const [confirm, setConfirm] = createSignal(false);
  const items = createMemo(() => [...vigla.projection().equipment.values()]);

  useSheetChanges(
    () =>
      name().trim() !== savedName() ||
      [...selected()].sort().join("\n") !==
        [...(savedIds() ? savedIds().split("\n") : [])].sort().join("\n"),
  );

  const action = createSaveAction<"save" | "remove">({
    append: (drafts) => vigla.append(drafts),
    toast: vigla.toast,
    onDone: (done) => {
      vigla.toast(done === "remove" ? "Preset deleted" : "Preset saved");
      props.onClose();
    },
  });

  function save() {
    action.submit("save", () =>
      equipmentPresetEvents(vigla.projection(), {
        presetId: props.presetId,
        name: name(),
        equipmentIds: selected(),
      }),
    );
  }

  function remove() {
    action.submit("remove", () => ({
      ok: true,
      value: [{ type: "equipment.preset-removed", payload: { presetId: props.presetId } }],
    }));
  }

  return (
    <>
      <label>
        Name
        <input
          maxlength={limits.name}
          list="vigla-preset-names"
          value={name()}
          onInput={(event) => setName(event.currentTarget.value)}
        />
        <datalist id="vigla-preset-names">
          <For each={presetSuggestions}>{(suggestion) => <option value={suggestion} />}</For>
        </datalist>
      </label>
      <fieldset class="needs">
        <legend>Equipment in this preset</legend>
        <For each={items()}>
          {(item) => (
            <label class="check">
              <input
                type="checkbox"
                checked={selected().includes(item.id)}
                onChange={(event) => {
                  const checked = event.currentTarget.checked;
                  setSelected((current) =>
                    checked
                      ? [...current.filter((id) => id !== item.id), item.id]
                      : current.filter((id) => id !== item.id),
                  );
                }}
              />
              {itemText(item)}
            </label>
          )}
        </For>
      </fieldset>
      <Show when={action.error()}>
        <p role="alert">{action.error()}</p>
      </Show>
      <button type="button" disabled={action.busy()} onClick={save}>
        Save preset
      </button>
      <Show when={existing()}>
        <Show
          when={confirm()}
          fallback={
            <button type="button" class="ghost" onClick={() => setConfirm(true)}>
              Delete preset…
            </button>
          }
        >
          <div class="row">
            <button type="button" class="grow" disabled={action.busy()} onClick={remove}>
              Delete preset
            </button>
            <button type="button" class="ghost grow" onClick={() => setConfirm(false)}>
              Keep
            </button>
          </div>
        </Show>
      </Show>
    </>
  );
}

/** Today's equipment in a few words: "Park", "Pull-up bar", "3 items" or "No equipment set". */
export function TodayEquipmentText() {
  const vigla = useContext(ViglaContext);

  const text = createMemo(() => {
    const projection = vigla.projection();
    const selection = todayEquipment(projection, vigla.today());

    const preset = selection.presetId
      ? projection.equipmentPresets.get(selection.presetId)
      : undefined;

    if (preset) return preset.name;

    if (selection.floorOnly) return "Floor only";
    const [first] = selection.equipmentIds;

    if (first === undefined) return "No equipment set";

    return selection.equipmentIds.length === 1
      ? (projection.equipment.get(first)?.name ?? "1 item")
      : `${selection.equipmentIds.length} items`;
  });

  return <>{text()}</>;
}

/**
 * "Today I have…": presets select their items, items toggle one by one, and Clear
 * removes the filter. Every change is saved, so the selection syncs to other devices.
 */
export function TodayEquipment() {
  const vigla = useContext(ViglaContext);
  const selection = createMemo(() => todayEquipment(vigla.projection(), vigla.today()));
  const filter = createMemo(() => filterExercises(vigla.projection(), vigla.today()));
  const items = createMemo(() => [...vigla.projection().equipment.values()]);
  const presets = createMemo(() => [...vigla.projection().equipmentPresets.values()]);
  const [adding, setAdding] = createSignal<string | null>(null);

  const action = createSaveAction<"select">({
    append: (drafts) => vigla.append(drafts),
    toast: vigla.toast,
    onDone: () => {},
  });

  function choose(equipmentIds: readonly string[], presetId: string | null, floorOnly = false) {
    action.submit("select", () =>
      todayEquipmentEvents(vigla.projection(), { equipmentIds, presetId, floorOnly }),
    );
  }

  /** A toggle like the items: a second tap clears it again. */
  function toggleFloor() {
    const current = todayEquipment(vigla.projection(), vigla.today());

    choose([], null, !current.floorOnly);
  }

  const floorButton = () => (
    <button
      type="button"
      class="toggle"
      aria-pressed={selection().floorOnly ? "true" : "false"}
      disabled={action.busy()}
      onClick={toggleFloor}
    >
      Floor only
    </button>
  );

  const filterText = () => {
    const current = filter();

    if (!current.active) return `No filter: all ${current.shown.length} exercises shown`;

    if (current.floorOnly)
      return `Floor only: ${current.shown.length} shown, ${current.hidden.length} hidden`;

    return `Filtered${presetName() ? ` by ${presetName()}` : ""}: ${current.shown.length} shown, ${current.hidden.length} hidden`;
  };

  function toggle(id: string) {
    // Read the selection at the tap, not a value still waiting for a render.
    const current = todayEquipment(vigla.projection(), vigla.today()).equipmentIds;

    choose(current.includes(id) ? current.filter((entry) => entry !== id) : [...current, id], null);
  }

  const presetName = () => {
    const id = selection().presetId;

    return id ? vigla.projection().equipmentPresets.get(id)?.name : undefined;
  };

  return (
    <section class="stack">
      <h2 class="sec-h">Today I have…</h2>
      <Show
        when={items().length}
        fallback={
          <>
            <div class="chips" role="group" aria-label="Equipment today">
              {floorButton()}
            </div>
            <div class="row">
              <p class="grow note">
                Add your equipment to show only the exercises you can do today.
              </p>
              {/* In place, so a running session stays open behind the sheet. */}
              <button
                type="button"
                class="ghost compact"
                onClick={() => setAdding(crypto.randomUUID())}
              >
                Add equipment
              </button>
            </div>
            <Show when={filter().active}>
              <div class="row">
                <p class="grow filter-status" role="status">
                  {filterText()}
                </p>
                <button
                  type="button"
                  class="ghost compact"
                  disabled={action.busy()}
                  onClick={() => choose([], null)}
                >
                  Clear
                </button>
              </div>
            </Show>
          </>
        }
      >
        <Show when={presets().length}>
          <div class="chips" role="group" aria-label="Equipment presets">
            <For each={presets()}>
              {(preset) => (
                <button
                  type="button"
                  class="toggle"
                  aria-pressed={selection().presetId === preset.id ? "true" : "false"}
                  disabled={action.busy() || !preset.equipmentIds.length}
                  onClick={() => choose(preset.equipmentIds, preset.id)}
                >
                  {preset.name}
                </button>
              )}
            </For>
          </div>
        </Show>
        <div class="chips" role="group" aria-label="Equipment today">
          {floorButton()}
          <For each={items()}>
            {(item) => (
              <button
                type="button"
                class="toggle"
                aria-pressed={selection().equipmentIds.includes(item.id) ? "true" : "false"}
                disabled={action.busy()}
                onClick={() => toggle(item.id)}
              >
                {itemText(item)}
              </button>
            )}
          </For>
        </div>
        <div class="row">
          <p class="grow filter-status" role="status">
            {filterText()}
          </p>
          <button
            type="button"
            class="ghost compact"
            disabled={action.busy() || !filter().active}
            onClick={() => choose([], null)}
          >
            Clear
          </button>
        </div>
      </Show>
      <EquipmentSheet equipmentId={adding()} onClose={() => setAdding(null)} />
    </section>
  );
}
