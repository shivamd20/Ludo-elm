module Page.Match exposing (Model, Msg, init, socket, update, view)

import Api
import Browser.Navigation as Nav
import Html exposing (Html, text)
import Html.Attributes as A
import Http
import Json.Decode as D
import Json.Encode as E
import Process
import Route
import Session exposing (Session, SocketEvent(..))
import Task
import Ui
import Words exposing (pick)


type alias Model =
    { size : Int
    , here : Int
    , connected : Bool

    -- Nobody has turned up for a while.
    , patience : Bool
    , creating : Bool
    }


type Msg
    = SocketEvent SocketEvent
    | Waited
    | PressedSolo
    | Created (Result Http.Error String)


type Incoming
    = Waiting Int
    | Matched String


init : Session -> Int -> ( Model, Cmd Msg )
init session size =
    ( { size = size, here = 0, connected = False, patience = False, creating = False }
    , Cmd.batch
        [ Session.connect session
            "/api/match/ws"
            [ ( "t", E.string "queue" ), ( "size", E.int size ), ( "pawns", E.int session.each ) ]
        , Process.sleep 12000 |> Task.perform (\_ -> Waited)
        ]
    )


socket : SocketEvent -> Msg
socket =
    SocketEvent


update : Nav.Key -> Session -> Msg -> Model -> ( Model, Cmd Msg )
update key session msg model =
    case msg of
        Waited ->
            ( { model | patience = True }, Cmd.none )

        PressedSolo ->
            ( { model | creating = True }
            , Api.createRoom { solo = True, size = model.size, each = session.each } Created
            )

        Created (Ok code) ->
            ( model, Nav.replaceUrl key (Route.toString (Route.Room code)) )

        Created (Err _) ->
            ( { model | creating = False }, Cmd.none )

        SocketEvent Opened ->
            ( { model | connected = True }, Cmd.none )

        SocketEvent Lost ->
            ( { model | connected = False }, Cmd.none )

        SocketEvent (Received value) ->
            case D.decodeValue incoming value of
                Ok (Waiting count) ->
                    ( { model | here = count }, Cmd.none )

                Ok (Matched code) ->
                    ( model, Nav.replaceUrl key (Route.toString (Route.Room code)) )

                Err _ ->
                    ( model, Cmd.none )


incoming : D.Decoder Incoming
incoming =
    D.field "t" D.string
        |> D.andThen
            (\t ->
                case t of
                    "waiting" ->
                        D.map Waiting (D.field "count" D.int)

                    "matched" ->
                        D.map Matched (D.field "code" D.string)

                    _ ->
                        D.fail t
            )


view : Session -> Model -> Html Msg
view session model =
    let
        w =
            pick session.lang
    in
    Html.main_ [ A.class "centre" ]
        [ Ui.notice
            (if model.connected then
                w "साथी ढूँढ रहे हैं" "Looking for players"

             else
                w "जुड़ रहे हैं…" "Connecting…"
            )
            [ Html.div [ A.class "seats-found", A.attribute "aria-hidden" "true" ]
                (List.map
                    (\i ->
                        Html.span [ A.classList [ ( "found", i <= model.here ) ] ] [ Ui.pawn Nothing ]
                    )
                    (List.range 1 model.size)
                )
            , Html.p [ A.attribute "aria-live" "polite" ]
                [ text
                    (w
                        (String.fromInt model.size
                            ++ " में से "
                            ++ String.fromInt (max 1 model.here)
                            ++ " खिलाड़ी आ गए। सबके आते ही खेल अपने आप शुरू होगा।"
                        )
                        (String.fromInt (max 1 model.here)
                            ++ " of "
                            ++ String.fromInt model.size
                            ++ " here. The game starts on its own once everyone has come."
                        )
                    )
                ]
            , if model.patience && model.here < model.size then
                Html.div [ A.class "instead" ]
                    [ Html.p [] [ text (w "अभी कोई नहीं मिला। तब तक घरवालों के साथ खेलें?" "Nobody yet. Play with the family instead?") ]
                    , Ui.button
                        { label = w "घरवालों के साथ खेलें" "Play with the family"
                        , class = "primary"
                        , onPress =
                            if model.creating then
                                Nothing

                            else
                                Just PressedSolo
                        }
                    ]

              else
                text ""
            , Ui.linkButton { label = w "वापस जाएँ" "Go back", class = "secondary", href = Route.toString Route.Home }
            ]
        ]
