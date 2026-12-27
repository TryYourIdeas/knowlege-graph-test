# Failure reports

The application writes one report for each hour that has failures. The file name is the end of the period in UTC.

Each report has the number of failures, an analysis by the agent, and one line for each failure.
The analysis can be incorrect. The number and the lines come from the code.

Git ignores the reports, because they can contain text of documents. This index does not list them.
