# Import queue design

Status: approved

## Purpose

An import must continue after a restart of the application. The user can add more directories during an import.

## Approaches

| Subject | Options | Decision by the user |
|---|---|---|
| Directories during an import | Add them to a queue, or one directory at a time | Add them to a queue |
| Storage of the queue | Neo4j, or a file on the disk | Neo4j |
| Pending files in the file list | Show them as `pending`, or show the progress bar only | Progress bar only |

## Queue

There is one `Pending` node for each file that waits. It has the path, the directory, the hash, the position and the number of starts.

1. When the user adds a directory, the application scans it and removes the files that are gone, as before.
2. It adds each new or changed file to the end of the queue. A file is in the queue only one time.
3. One worker processes the files in sequence.
4. After a file is `indexed` or `failed`, the worker deletes its node.

## Restart

The worker starts when the server starts. It does not wait for a request.
A file that was in progress starts again. The graph gets a file in one transaction, thus no partial file stays.
If a file was started 3 times and did not complete, it becomes `failed`. This stops a restart loop.
A normal stop of the server does not count as a start.

The job for titles and topics starts after the queue is empty.

## Endpoint or database not available

If the model endpoint or Neo4j does not respond, the file stays in the queue. The file is not `failed`.
The worker tries again after 60 seconds. The page shows the reason.

## Page

- The button **Add folder** stays available during an import.
- The total on the progress bar increases when the user adds a directory.
- After a restart, the total is the number of files that wait.

## Limits

- The user cannot remove a file or a directory from the queue.
- **Remove selected** is not available during an import, as before.
- The list of failures and warnings is in memory only. A restart clears it.

## Verification

- Unit tests for the queue, the restart, the 3 starts and the retry.
- Database tests for the `Pending` nodes.
- A check that stops the server during an import and starts it again.
