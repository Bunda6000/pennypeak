/**
 * The device has no web server, so the file-upload interceptor the controllers name does nothing:
 * the request dispatcher hands the uploaded file to the controller itself. Nest still wants a
 * class to construct, so this returns an empty one.
 */
export function FileInterceptor(): new () => object {
  return class NoUploadInterceptor {
    intercept(_context: unknown, next: { handle(): unknown }): unknown {
      return next.handle();
    }
  };
}
