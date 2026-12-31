port module Session exposing
    ( Session
    , SocketEvent(..)
    , blank
    , connect
    , copied
    , decoder
    , disconnect
    , leave
    , named
    , save
    , send
    , share
    , socket
    , speak
    )

{-| Who is playing on this browser, and the connection to the server.
The JavaScript half is client/main.ts.
-}

import Family exposing (Face)
import Json.Decode as D exposing (Decoder)
import Json.Encode as E
import Words exposing (Lang)


type alias Session =
    { token : String

    -- What the player typed, or "" if they never did.
    , name : String

    -- They have hosted or accepted an invitation, so do not ask again who they are.
    , met : Bool

    -- Used until they give a name, in each language.
    , alias : ( String, String )
    , origin : String
    , lang : Lang
    , muted : Bool
    , voice : Bool
    , face : Face
    , pawnSet : String
    , die : String
    , hall : String

    -- Last choices on the home screen.
    , size : Int
    , each : Int

    -- Earned by playing and by coming back each day. Never spent.
    , lamps : Int
    , blessed : String
    , blessings : Int

    -- Codes of games already rewarded, newest first.
    , credited : List String

    -- Rolls and choices made while the pointing hand is still helping.
    , rolls : Int
    , choices : Int
    }


blank : Session
blank =
    { token = ""
    , name = ""
    , met = False
    , alias = ( "खिलाड़ी", "Player" )
    , origin = ""
    , lang = Words.Hindi
    , muted = False
    , voice = True
    , face = Family.Nani
    , pawnSet = "classic"
    , die = "ivory"
    , hall = "diya"
    , size = 2
    , each = 2
    , lamps = 0
    , blessed = ""
    , blessings = 0
    , credited = []
    , rolls = 0
    , choices = 0
    }


named : Session -> String
named session =
    if session.name == "" then
        Words.pick session.lang (Tuple.first session.alias) (Tuple.second session.alias)

    else
        session.name


type SocketEvent
    = Opened
    | Lost
    | Received D.Value


port outgoing : E.Value -> Cmd msg


port socketEvents : (D.Value -> msg) -> Sub msg


port copied : (Bool -> msg) -> Sub msg


{-| Anything missing or odd falls back to a fresh player's setting.
-}
decoder : Decoder Session
decoder =
    let
        with field inner fallback =
            D.map2 (|>) (D.oneOf [ D.field field inner, D.succeed fallback ])
    in
    D.succeed Session
        |> with "token" D.string blank.token
        |> with "name" D.string blank.name
        |> with "met" D.bool blank.met
        |> with "alias" (D.map2 Tuple.pair (D.index 0 D.string) (D.index 1 D.string)) blank.alias
        |> with "origin" D.string blank.origin
        |> with "lang" (D.map Words.fromCode D.string) blank.lang
        |> with "muted" D.bool blank.muted
        |> with "voice" D.bool blank.voice
        |> with "face" Family.decoder blank.face
        |> with "pawnSet" D.string blank.pawnSet
        |> with "die" D.string blank.die
        |> with "hall" D.string blank.hall
        |> with "size" (D.map (clamp 2 4) D.int) blank.size
        |> with "each" D.int blank.each
        |> with "lamps" D.int blank.lamps
        |> with "blessed" D.string blank.blessed
        |> with "blessings" D.int blank.blessings
        |> with "credited" (D.list D.string) blank.credited
        |> with "rolls" D.int blank.rolls
        |> with "choices" D.int blank.choices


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
          , E.object
                ([ ( "token", E.string session.token )
                 , ( "name", E.string (named session) )
                 , ( "face", E.string (Family.id session.face) )
                 , ( "look", E.string session.pawnSet )
                 ]
                    ++ hello
                )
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
    tagged "save"
        [ ( "player"
          , E.object
                [ ( "name", E.string session.name )
                , ( "met", E.bool session.met )
                , ( "lang", E.string (Words.code session.lang) )
                , ( "muted", E.bool session.muted )
                , ( "voice", E.bool session.voice )
                , ( "face", E.string (Family.id session.face) )
                , ( "pawnSet", E.string session.pawnSet )
                , ( "die", E.string session.die )
                , ( "hall", E.string session.hall )
                , ( "size", E.int session.size )
                , ( "each", E.int session.each )
                , ( "lamps", E.int session.lamps )
                , ( "blessed", E.string session.blessed )
                , ( "blessings", E.int session.blessings )
                , ( "credited", E.list E.string (List.take 20 session.credited) )
                , ( "rolls", E.int session.rolls )
                , ( "choices", E.int session.choices )
                ]
          )
        ]


{-| Says something aloud in the player's language, as one of the family or as the narrator.
A new line replaces one still being spoken, unless it is `after`.
-}
speak : Session -> { who : Maybe Face, after : Bool } -> String -> Cmd msg
speak session { who, after } text =
    if session.muted || not session.voice || text == "" then
        Cmd.none

    else
        let
            { pitch, rate } =
                who |> Maybe.map Family.voice |> Maybe.withDefault { pitch = 1, rate = 0.95 }
        in
        tagged "speak"
            [ ( "text", E.string text )
            , ( "lang", E.string (Words.pick session.lang "hi-IN" "en-IN") )
            , ( "pitch", E.float pitch )
            , ( "rate", E.float rate )
            , ( "after", E.bool after )
            ]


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
