# Chat limited to selected files design

Status: approved

## Purpose

The user selects files in the file list to limit the questions to their passages.

## Behavior

- With selected files, each graph tool gives only data of these files. Thus, citations come only from them.
- Without selected files, the chat uses all files.
- The check boxes that select files for removal also select files for the chat.
- A line above the question box shows the number of selected files.

## Conversation

| Options | Decision by the user |
|---|---|
| Keep the conversation, clear it, or keep it and send all turns to the model | Keep the conversation |

Each question shows the number of files that it used.
The model gets only the earlier turns that used the same files.

## Limit

An entity name comes from the first file that had the entity. It can differ a little from the name in a selected file.
