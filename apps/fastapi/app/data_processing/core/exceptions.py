"""Domain exceptions used by the data-processing package."""


class DataProcessingError(Exception):
    """Base exception for expected data-processing errors."""


class SourceFileError(DataProcessingError):
    """A required source file is missing or cannot be read."""


class HeaderNotFoundError(DataProcessingError):
    """The expected header marker could not be located in a worksheet."""


class SchemaMismatchError(DataProcessingError):
    """A source table does not contain the columns required by a stage."""
