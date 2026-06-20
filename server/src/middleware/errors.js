export function notFound(req, res) {
  res.status(404).json({ message: `Route not found: ${req.method} ${req.originalUrl}` });
}

export function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);

  if (error?.issues) {
    return res.status(400).json({
      message: 'Please check the submitted information.',
      errors: error.issues,
    });
  }

  console.error(error);
  return res.status(error.status || 500).json({
    message: error.status ? error.message : 'Something went wrong on the server.',
  });
}
