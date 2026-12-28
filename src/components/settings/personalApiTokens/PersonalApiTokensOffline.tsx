/** Stands in for the token list when it was never fetched and there is no connection to fetch it. */
export default function PersonalApiTokensOffline() {
  return (
    <p role="status" className="text-label text-muted-foreground">
      Managing tokens needs an internet connection. It will open here once you are back online.
    </p>
  )
}
