port module Session exposing
    ( Session
    , SocketEvent(..)
    , connect
    , copied
    , decoder
    , disconnect
    , leave
    , save
    , send
    , share
    , socket
    )

{-| Who is playing on this browser, and the connection to the server.
The JavaScript half is client/main.ts.
-}

import Json.Decode as D exposing (Decoder)
import Json.Encode as E


type alias Session =
    { token : String
    , name : String
    , muted : Bool
    , origin : String
    }


type SocketEvent
    = Opened
    | Lost
    | Received D.Value


port outgoing : E.Value -> Cmd msg


port socketEvents : (D.Value -> msg) -> Sub msg


port copied : (Bool -> msg) -> Sub msg


decoder : Decoder Session
decoder =
    D.map4 Session
        (D.field "token" D.string)
        (D.field "name" D.string)
        (D.field "muted" D.bool)
        (D.field "origin" D.string)


tagged : String -> List ( String, E.Value ) -> Cmd msg
tagged tag fields =
    outgoing (E.object (( "tag", E.string tag ) :: fields))


{-| Opens a socket and sends `hello` on it, now and after every reconnect.
Replaces any socket already open.
-}
connect : Session -> String -> List ( String, E.Value ) -> Cmd msg
connect session path hello =
    tagged "connect"
        [ ( "path", E.string path )
        , ( "hello"
          , E.object (( "token", E.string session.token ) :: ( "name", E.string session.name ) :: hello)
          )
        ]


send : String -> List ( String, E.Value ) -> Cmd msg
send t fields =
    tagged "send" [ ( "message", E.object (( "t", E.string t ) :: fields) ) ]


disconnect : Cmd msg
disconnect =
    tagged "disconnect" []


{-| Give up the seat, then close.
-}
leave : Cmd msg
leave =
    tagged "leave" []


save : Session -> Cmd msg
save session =
    tagged "save" [ ( "name", E.string session.name ), ( "muted", E.bool session.muted ) ]


{-| Opens the system share sheet, or copies the link where there is none.
-}
share : { url : String, text : String } -> Cmd msg
share { url, text } =
    tagged "share" [ ( "url", E.string url ), ( "text", E.string text ) ]


socket : (SocketEvent -> msg) -> Sub msg
socket toMsg =
    let
        event =
            D.field "event" D.string
                |> D.andThen
                    (\name ->
                        case name of
                            "open" ->
                                D.succeed Opened

                            "message" ->
                                D.map Received (D.field "data" D.value)

                            _ ->
                                D.succeed Lost
                    )
    in
    socketEvents (D.decodeValue event >> Result.withDefault Lost >> toMsg)
