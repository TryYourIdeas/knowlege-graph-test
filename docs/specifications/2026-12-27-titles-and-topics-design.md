# File titles and topics design

Status: approved

## Purpose

The user wants to identify files by their title and to know their topics.
A list of all topics will later be used to filter, categorize and search.

## Approaches

| Subject | Options | Decision by the user |
|---|---|---|
| Use of topics | Filter and agent search, filter only, or storage only | Storage only. Filter and search come later. |
| Topic names | Reuse of current topics, free names for each file, or a fixed list | Reuse of current topics |
| File view | The original file, or the extracted text | The original file |
| Current files | Automatic generation, or a button | Automatic generation |

## Data

| Item | Storage |
|---|---|
| Title | `title` property of the `Document` node |
| Topic list | One `Topic` node for each topic. The name is unique without regard to case. |
| Topics of a file | `HAS_TOPIC` relationship from `Document` to `Topic` |

The page shows the topics of a file as a list with commas.
If a topic has no file, the application deletes it.

## Generation

For each file, the ingestion model gets one more call through a tool.
The input is the first 6000 characters of the file and the current topic list.
The result is a title and a maximum of 5 topics.

The model uses the title of the document. If there is no title, it writes a short one.
If the call fails, the file stays `indexed`. The page shows the file name as the title.

## Current files

At the first request after a start, the application finds the indexed files without a title.
A background job reads their stored text. It does not read the disk and does not extract the graph again.
The progress bar shows the job. While it operates, you cannot add or remove files. The chat operates.
A file that fails is tried again after the next start.

## File list

| Column | Content |
|---|---|
| Check box | Selects the file for removal |
| Title | A link that opens the file in a new tab |
| Status | `indexed` or `failed` |

If the pointer or the keyboard focus is on a title, a panel shows the file, folder, topics and date.
For a failed file, the panel also shows the error. A failed file has no topics.

## File view

`GET /api/files/content?path=` sends the original file.
The route accepts only a path that is in the file index.
A PDF opens in the PDF viewer of the browser. Markdown and text files show as plain text.

## Limits

- The title and the topics come from the start of the file.
- The model can select a topic that you would not select.
- If a file is not on the disk, the new tab shows an error.

## Verification

- Unit tests for generation, the background job and the file view route.
- Database tests for the `Topic` nodes.
- Component tests and the end-to-end test for the list.
- A check with the real model on sample files.
