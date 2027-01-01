import { createSignal, onSettled, Show } from "solid-js";
import { update, type Message, type Model, type Objection } from "./objections-model.ts";

const idle: Model = { kind: "idle" };
const unreachable = "Could not save this. Check your connection and try again.";

async function save(objection: Objection, signal: AbortSignal): Promise<Message> {
  try {
    const response = await fetch("/api/nombroj/objections", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(objection),
      signal,
    });

    if (response.ok) return { kind: "saved", objects: objection.objects };

    const data: unknown = await response.json();

    return {
      kind: "failed",
      message:
        data && typeof data === "object" && "error" in data && typeof data.error === "string"
          ? data.error
          : unreachable,
    };
  } catch {
    return { kind: "failed", message: unreachable };
  }
}

/** Records objections that arrive by email. Who objected is never listed. */
export function Objections() {
  let current = idle;
  let form!: HTMLFormElement;
  const [model, setModel] = createSignal<Model>(current);
  const controller = new AbortController();

  onSettled(() => () => controller.abort());

  function dispatch(message: Message) {
    if (controller.signal.aborted) return;

    const transition = update(current, message);

    current = transition.model;
    setModel(current);

    if (message.kind === "saved") form.reset();

    if (transition.save) void save(transition.save, controller.signal).then(dispatch);
  }

  const saving = () => model().kind === "saving";

  const result = () => {
    const value = model();

    if (value.kind !== "saved") return "";

    return value.objects ? "The account is no longer counted." : "The account is counted again.";
  };

  const problem = () => {
    const value = model();

    return value.kind === "failed" ? value.message : "";
  };

  return (
    <section aria-labelledby="objections">
      <h2 id="objections">Objections</h2>
      <p>Leaves an account out of all account numbers. Visitor counts are anonymous and stay.</p>
      <form
        ref={(element) => {
          form = element;
        }}
        onSubmit={(event) => {
          event.preventDefault();
          const email = new FormData(form).get("email");
          const pressed = event.submitter;

          dispatch({
            kind: "submit",
            objection: {
              email: typeof email === "string" ? email : "",
              objects: !(pressed instanceof HTMLButtonElement && pressed.value === "count"),
            },
          });
        }}
      >
        <label for="objection-email">Email address</label>
        <input id="objection-email" name="email" type="email" required autocomplete="off" />
        <div class="nombroj-actions">
          <button disabled={saving()}>Stop counting</button>
          <button value="count" disabled={saving()}>
            Count again
          </button>
        </div>
      </form>
      <p role="status">{result()}</p>
      <Show when={problem()}>
        <p role="alert">{problem()}</p>
      </Show>
    </section>
  );
}
