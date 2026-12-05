# Polymuse sample project

One project that uses every part of Polymuse. Open a workflow on the canvas and press Run.

## Modules (your code, in any language)

- `modules/ml-lab` (Python): a small neural network written in numpy and trained with gradient
  descent, plus the plots a notebook would draw. Its `pyproject.toml` lists numpy, scikit-learn,
  plotly and matplotlib. Polymuse installs them into a virtualenv for the module (under `.polymuse/`) the first time it
  starts, which takes a minute.
- `modules/python-analytics` (Python): statistics with only the standard library.
- `modules/typescript-transforms` (TypeScript): risk scoring and formatting.

Each module runs in its own Graftcode Gateway. Its public static methods become nodes. Edit a file,
save it, and the nodes update.

## Workflows

| Workflow | What it shows |
| --- | --- |
| `ml-training` | Trains the network and renders every kind of output: interactive Plotly figures (scatter, training curves, confusion-matrix heatmap, ROC curve), a matplotlib image (decision boundary), a bar chart comparing five scikit-learn models, a table of scores and a line chart of the training history. Each run is saved to the database. It also opens as a small app (form, Run button, results). |
| `notes-list`, `notes-create`, `notes-delete` | A REST API built from blocks: HTTP route triggers, data blocks, and branching (`notes-create` answers 400 when the title is missing). |
| `ml-train`, `ml-runs` | The training API that `apps/studio` uses. |
| `weather-now` | Calls a web API (Open-Meteo, no key needed) with an HTTP request block. |
| `weather-cities` | Reuses `weather-now` once per city with For each, and charts the result. |
| `weather-log` | A scheduled job (switch the trigger on) that calls `weather-cities` and stores the readings without duplicates. |
| `weather-history` | `GET /api/weather`: a SQL summary per city. |
| `secret-greeting` | Reads a secret from `.env`. Copy `.env.example` to `.env` first; run logs show the value as ••••. |
| `transaction-analysis`, `statistics-pipeline` | Python and TypeScript modules working in one graph. |

## The app

`apps/studio` is a React + Express app whose back end is the workflows above. Its `/api` requests
go to the workflows' HTTP routes. Start it from the Apps panel (Run app). Its tabs are Train a
model, Notes and Weather. Each request it makes shows up under Recent runs, and clicking a run
shows it on the canvas.

## The database

`db/schema.sql` defines the tables. Polymuse applies it whenever it changes. The data lives in
`.polymuse/data/app.db`, which is never committed.

## Without the editor

```sh
polymuse serve .             # routes, schedules and the workflow API, headless
polymuse run ml-training -i dataset=spiral -i epochs=800
```

Ask Muse to change any of it, for example: "add a dataset input for the number of classes" or
"make notes searchable by tag".
